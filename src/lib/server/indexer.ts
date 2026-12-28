import "server-only";
import { Address, scValToNative, type xdr } from "@stellar/stellar-sdk";
import { BORROW } from "@/lib/config";
import { db, getMeta, setMeta } from "./db";
import { server } from "./chain";

/**
 * Persistent event indexer: copies every confidential-token event from the Stellar RPC into SQLite, so
 * history outlives the RPC's ~7-day window. Runs on demand (at most every 8s) behind a single-flight lock.
 */
const KNOWN = new Set(["register", "deposit", "merge", "withdraw", "transfer", "set_spender", "spender_transfer", "revoke_spender", "clawback"]);
const MIN_GAP_MS = 8_000;
const g = globalThis as unknown as { __cofferIdx?: { running?: Promise<void>; last: number } };
g.__cofferIdx ??= { last: 0 };

function tokenContracts(): string[] {
  const list = (db().prepare("SELECT contract FROM tokens").all() as { contract: string }[]).map((r) => r.contract);
  if (BORROW?.cCircleUsdc && !list.includes(BORROW.cCircleUsdc)) list.push(BORROW.cCircleUsdc);
  if (BORROW?.cBlendUsdc && !list.includes(BORROW.cBlendUsdc)) list.push(BORROW.cBlendUsdc);
  return list;
}

const addr = (v?: xdr.ScVal) => {
  try {
    return v ? Address.fromScVal(v).toString() : null;
  } catch {
    return null;
  }
};

async function syncContract(contract: string) {
  const ckey = `cursor:${contract}`;
  let cursor = getMeta(ckey);
  const health = await server.getHealth();
  const oldest = (health as unknown as { oldestLedger?: number }).oldestLedger ?? 0;
  const ins = db().prepare(
    `INSERT OR IGNORE INTO events (id, contract, ledger, closed_at, tx_hash, type, a1, a2, a3, amount, auditor_id, topic_xdr, value_xdr)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  );
  for (let pages = 0; pages < 40; pages++) {
    const filters = [{ type: "contract" as const, contractIds: [contract] }];
    let resp;
    try {
      resp = cursor ? await server.getEvents({ filters, cursor, limit: 200 }) : await server.getEvents({ filters, startLedger: oldest + 60, limit: 200 });
    } catch (e) {
      // A cursor older than the RPC window: restart from the window's floor (older rows are already stored).
      if (cursor && /cursor|range|ledger/i.test(String(e))) {
        cursor = undefined;
        continue;
      }
      throw e;
    }
    for (const ev of resp.events) {
      const name = ev.topic[0]?.sym?.().toString();
      if (!name || !KNOWN.has(name)) continue;
      let amount: string | null = null;
      let auditorId: number | null = null;
      try {
        const v = scValToNative(ev.value) as Record<string, unknown>;
        if (v && typeof v === "object") {
          if (v.amount !== undefined) amount = String(v.amount);
          if (v.auditor_id !== undefined) auditorId = Number(v.auditor_id);
        }
      } catch {}
      ins.run(
        ev.id, contract, ev.ledger, ev.ledgerClosedAt ?? null, ev.txHash, name,
        addr(ev.topic[1]), addr(ev.topic[2]), addr(ev.topic[3]), amount, auditorId,
        JSON.stringify(ev.topic.map((t) => t.toXDR("base64"))), ev.value.toXDR("base64"),
      );
    }
    const next = resp.cursor;
    if (!next || next === cursor) break;
    cursor = next;
    setMeta(ckey, cursor);
    const scanned = Number(BigInt(cursor.split("-")[0]!) >> 32n);
    if (scanned >= resp.latestLedger) break;
  }
  setMeta(`synced:${contract}`, String(Date.now()));
}

export async function ensureIndexed(force = false): Promise<void> {
  const st = g.__cofferIdx!;
  if (st.running) return st.running;
  if (!force && Date.now() - st.last < MIN_GAP_MS) return;
  st.running = (async () => {
    try {
      for (const c of tokenContracts()) await syncContract(c);
    } catch (e) {
      console.error("[indexer]", e instanceof Error ? e.message : e);
    } finally {
      st.last = Date.now();
      st.running = undefined;
    }
  })();
  return st.running;
}

export type IndexedEvent = {
  id: string; contract: string; ledger: number; closedAt: string | null; txHash: string; type: string;
  from: string | null; to: string | null; account: string | null; amount: string | null; auditorId: number | null;
};

type Row = { id: string; contract: string; ledger: number; closed_at: string | null; tx_hash: string; type: string; a1: string | null; a2: string | null; a3: string | null; amount: string | null; auditor_id: number | null };

function shape(r: Row): IndexedEvent {
  const one = ["register", "merge", "clawback"].includes(r.type);
  return {
    id: r.id, contract: r.contract, ledger: r.ledger, closedAt: r.closed_at, txHash: r.tx_hash, type: r.type,
    account: one ? r.a1 : null, from: one ? null : r.type === "spender_transfer" ? r.a2 : r.a1, to: one ? null : r.type === "spender_transfer" ? r.a3 : r.a2,
    amount: r.amount, auditorId: r.auditor_id,
  };
}

export function eventsFor(address: string, limit = 200): IndexedEvent[] {
  const rows = db()
    .prepare("SELECT * FROM events WHERE a1 = ? OR a2 = ? OR a3 = ? ORDER BY ledger DESC, id DESC LIMIT ?")
    .all(address, address, address, limit) as Row[];
  return rows.map(shape);
}

export function indexStats() {
  const r = db().prepare("SELECT COUNT(*) AS n, MAX(ledger) AS top FROM events").get() as { n: number; top: number | null };
  return { events: r.n, latestLedger: r.top ?? 0 };
}
