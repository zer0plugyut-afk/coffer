import "server-only";
import { Address, TransactionBuilder, type Operation } from "@stellar/stellar-sdk";
import { CONTRACTS, NETWORK, isCofferToken, isG } from "@/lib/config";
import { MAX_QUOTE_MS, OPEN_STATUSES, checkTakerAuth, verifySwapMessage, type IntentSeals, type QuoteSeals, type Swap, type SwapEvent, type SwapStatus } from "@/lib/swap-core";
import { rpcCall } from "./chain";
import { db } from "./db";

/** Market makers allowed to see and quote intents (comma-separated G addresses in COFFER_MAKER_ADDRESSES). */
export function makerAddresses(): string[] {
  return (process.env.COFFER_MAKER_ADDRESSES ?? "").split(/[\s,]+/).map((s) => s.trim()).filter(isG);
}

let ready = false;
function t() {
  const d = db();
  if (!ready) {
    d.exec(`CREATE TABLE IF NOT EXISTS swaps (
      id TEXT PRIMARY KEY, taker TEXT NOT NULL, token_a TEXT NOT NULL, token_b TEXT NOT NULL, seals TEXT NOT NULL,
      expires_at INTEGER NOT NULL, status TEXT NOT NULL, maker TEXT, quote_id TEXT UNIQUE, quote_seals TEXT, data_b TEXT,
      quote_expiry_ledger INTEGER, quote_expires_at INTEGER, taker_auth TEXT, data_a TEXT, settle_tx TEXT, note TEXT,
      events TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS swaps_taker ON swaps(taker, created_at);
    CREATE INDEX IF NOT EXISTS swaps_status ON swaps(status, created_at);`);
    ready = true;
  }
  return d;
}

type Row = Record<string, string | number | null>;
function toSwap(r: Row): Swap {
  const j = <T,>(v: unknown) => (v ? (JSON.parse(String(v)) as T) : null);
  return {
    id: String(r.id), taker: String(r.taker), tokenA: String(r.token_a), tokenB: String(r.token_b), seals: j<IntentSeals>(r.seals)!,
    expiresAt: Number(r.expires_at), status: r.status as SwapStatus, maker: (r.maker as string) ?? null, quoteId: (r.quote_id as string) ?? null,
    quoteSeals: j<QuoteSeals>(r.quote_seals), dataB: (r.data_b as string) ?? null, quoteExpiryLedger: r.quote_expiry_ledger == null ? null : Number(r.quote_expiry_ledger),
    quoteExpiresAt: r.quote_expires_at == null ? null : Number(r.quote_expires_at), takerAuth: (r.taker_auth as string) ?? null, dataA: (r.data_a as string) ?? null,
    settleTx: (r.settle_tx as string) ?? null, note: (r.note as string) ?? null, events: j<SwapEvent[]>(r.events) ?? [],
    createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
  };
}

function save(s: Swap) {
  t().prepare(
    `UPDATE swaps SET status=?, maker=?, quote_id=?, quote_seals=?, data_b=?, quote_expiry_ledger=?, quote_expires_at=?, taker_auth=?, data_a=?, settle_tx=?, note=?, events=?, updated_at=? WHERE id=?`,
  ).run(s.status, s.maker, s.quoteId, s.quoteSeals ? JSON.stringify(s.quoteSeals) : null, s.dataB, s.quoteExpiryLedger, s.quoteExpiresAt, s.takerAuth, s.dataA, s.settleTx, s.note, JSON.stringify(s.events), Date.now(), s.id);
}

function step(s: Swap, status: SwapStatus | "failed", extra: Partial<SwapEvent> = {}) {
  if (status !== "failed") s.status = status;
  s.events.push({ s: status, at: Date.now(), ...extra });
}

/** Lazily expire intents and quotes whose time has passed. */
function refresh(s: Swap): Swap {
  const now = Date.now();
  let changed = false;
  if ((s.status === "posted" || s.status === "quoted") && now > s.expiresAt) {
    step(s, "expired", { note: "The request ran out of time" });
    changed = true;
  } else if ((s.status === "quoted" || s.status === "accepted") && s.quoteExpiresAt && now > s.quoteExpiresAt) {
    step(s, "expired", { note: "The quote ran out of time" });
    changed = true;
  }
  if (changed) save(s);
  return s;
}

export function getSwap(id: string): Swap | null {
  const r = t().prepare("SELECT * FROM swaps WHERE id = ?").get(id) as Row | undefined;
  return r ? refresh(toSwap(r)) : null;
}

/** Swaps an account posted, and (for makers) swaps it can quote or has quoted. */
export function listSwaps(address: string): { asTaker: Swap[]; asMaker: Swap[] } {
  const d = t();
  const asTaker = (d.prepare("SELECT * FROM swaps WHERE taker = ? ORDER BY created_at DESC LIMIT 200").all(address) as Row[]).map((r) => refresh(toSwap(r)));
  let asMaker: Swap[] = [];
  if (makerAddresses().includes(address)) {
    asMaker = (d.prepare("SELECT * FROM swaps WHERE (status = 'posted' OR maker = ?) AND taker != ? ORDER BY created_at DESC LIMIT 200").all(address, address) as Row[])
      .map((r) => refresh(toSwap(r)))
      .filter((s) => s.maker === address || (s.status === "posted" && !!s.seals.makers[address]));
  }
  return { asTaker, asMaker };
}

export class SwapError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}
const need = (ok: unknown, msg: string, status = 400) => {
  if (!ok) throw new SwapError(msg, status);
};
const isSealed = (v: unknown) => !!v && typeof v === "object" && ["R", "c", "n"].every((k) => typeof (v as Record<string, unknown>)[k] === "string" && /^[0-9a-f]+$/i.test((v as Record<string, string>)[k]!));

export type PostIntent = { id: string; taker: string; tokenA: string; tokenB: string; seals: IntentSeals; expiresAt: number; ts: number; sig: string };
export function postIntent(p: PostIntent): Swap {
  need(/^[0-9a-f-]{16,64}$/i.test(p.id ?? ""), "Bad request id");
  need(isG(p.taker), "Bad account");
  need(isCofferToken(p.tokenA) && isCofferToken(p.tokenB) && p.tokenA !== p.tokenB, "Pick two different tokens");
  need(p.seals && isSealed(p.seals.taker?.amount) && isSealed(p.seals.taker?.min), "Missing sealed amounts");
  const makers = makerAddresses();
  const sealedFor = Object.keys(p.seals.makers ?? {}).filter((m) => makers.includes(m) && isSealed(p.seals.makers[m]!.amount) && isSealed(p.seals.makers[m]!.min));
  need(sealedFor.length > 0, "No market maker can read this request yet");
  need(!makers.includes(p.taker), "A market maker account can't post a request to itself");
  const now = Date.now();
  need(p.expiresAt > now + 60_000 && p.expiresAt <= now + 7 * 24 * 3600_000, "Pick an expiry between 1 minute and 7 days");
  need(verifySwapMessage(p.taker, "post", p.id, p.ts, p.sig), "Signature check failed", 401);
  const seals: IntentSeals = { taker: p.seals.taker, makers: Object.fromEntries(sealedFor.map((m) => [m, p.seals.makers[m]!])) };
  const events: SwapEvent[] = [{ s: "posted", at: now, by: p.taker }];
  t().prepare("INSERT INTO swaps (id, taker, token_a, token_b, seals, expires_at, status, events, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(p.id, p.taker, p.tokenA, p.tokenB, JSON.stringify(seals), p.expiresAt, "posted", JSON.stringify(events), now, now);
  return getSwap(p.id)!;
}

export type SwapAction =
  | { action: "quote"; maker: string; quoteId: string; dataB: string; quoteSeals: QuoteSeals; expiryLedger: number; quoteExpiresAt: number; ts: number; sig: string }
  | { action: "decline"; maker: string; ts: number; sig: string }
  | { action: "cancel"; taker: string; ts: number; sig: string }
  | { action: "accept"; taker: string; dataA: string; takerAuth: string }
  | { action: "settle"; maker: string; xdr: string };

export async function actOnSwap(id: string, a: SwapAction): Promise<Swap> {
  const s = getSwap(id);
  need(s, "Swap not found", 404);
  const sw = s!;
  switch (a.action) {
    case "quote": {
      need(makerAddresses().includes(a.maker), "This account isn't a market maker", 403);
      need(sw.status === "posted" || (sw.status === "quoted" && sw.maker === a.maker), "This request can't be quoted now");
      need(!!sw.seals.makers[a.maker], "This request wasn't shared with you");
      need(/^[0-9a-f]{64}$/.test(a.quoteId ?? ""), "Bad quote id");
      need(a.quoteSeals && isSealed(a.quoteSeals.taker) && isSealed(a.quoteSeals.maker), "Missing sealed quote");
      need(typeof a.dataB === "string" && a.dataB.length > 100, "Missing your payment proof");
      const now = Date.now();
      need(a.quoteExpiresAt > now + 30_000 && a.quoteExpiresAt <= now + MAX_QUOTE_MS, "Pick a quote time between 30 seconds and 6 hours");
      need(Number.isInteger(a.expiryLedger) && a.expiryLedger > 0, "Bad quote expiry");
      need(verifySwapMessage(a.maker, "quote", id, a.ts, a.sig), "Signature check failed", 401);
      Object.assign(sw, { maker: a.maker, quoteId: a.quoteId, dataB: a.dataB, quoteSeals: a.quoteSeals, quoteExpiryLedger: a.expiryLedger, quoteExpiresAt: Math.min(a.quoteExpiresAt, sw.expiresAt + MAX_QUOTE_MS), takerAuth: null, dataA: null, note: null });
      step(sw, "quoted", { by: a.maker });
      break;
    }
    case "decline": {
      need(makerAddresses().includes(a.maker), "This account isn't a market maker", 403);
      need(sw.status === "posted" || (sw.status === "quoted" && sw.maker === a.maker), "This request can't be declined now");
      need(verifySwapMessage(a.maker, "decline", id, a.ts, a.sig), "Signature check failed", 401);
      sw.maker = a.maker;
      step(sw, "declined", { by: a.maker });
      break;
    }
    case "cancel": {
      need(a.taker === sw.taker, "Only the person who posted this can cancel it", 403);
      need(sw.status === "posted" || sw.status === "quoted", "This swap can't be cancelled now");
      need(verifySwapMessage(a.taker, "cancel", id, a.ts, a.sig), "Signature check failed", 401);
      step(sw, "cancelled", { by: a.taker });
      break;
    }
    case "accept": {
      need(a.taker === sw.taker, "Only the person who posted this can accept", 403);
      need(sw.status === "quoted", "There's no open quote to accept");
      const err = checkTakerAuth(a.takerAuth, { taker: sw.taker, swapContract: CONTRACTS.swap, quoteId: sw.quoteId!, expiryLedger: sw.quoteExpiryLedger!, dataA: a.dataA, dataB: sw.dataB!, networkPassphrase: NETWORK.passphrase });
      need(!err, err ?? "");
      Object.assign(sw, { takerAuth: a.takerAuth, dataA: a.dataA, note: null });
      step(sw, "accepted", { by: a.taker });
      break;
    }
    case "settle": {
      need(a.maker === sw.maker, "Only the quoting market maker can settle", 403);
      need(sw.status === "accepted", "This swap isn't ready to settle");
      let tx;
      try {
        tx = TransactionBuilder.fromXDR(a.xdr, NETWORK.passphrase);
      } catch {
        throw new SwapError("Unreadable transaction");
      }
      need("source" in tx && tx.source === sw.maker && tx.operations.length === 1, "The transaction must come from the maker");
      const op = tx.operations[0] as Operation.InvokeHostFunction;
      need(op.type === "invokeHostFunction" && op.func.switch().name === "hostFunctionTypeInvokeContract", "Not a swap transaction");
      const ic = op.func.invokeContract();
      const args = ic.args();
      need(Address.fromScAddress(ic.contractAddress()).toString() === CONTRACTS.swap && ic.functionName().toString() === "settle", "Not a swap transaction");
      need(Buffer.from(args[0]!.bytes()).toString("hex") === sw.quoteId && args[4]!.toXDR("base64") === sw.dataA && args[7]!.toXDR("base64") === sw.dataB, "The transaction doesn't match this swap");
      step(sw, "settling", { by: a.maker });
      save(sw);
      const r = await submit(a.xdr);
      if (r.ok) {
        sw.settleTx = r.hash ?? null;
        step(sw, "settled", { tx: r.hash });
      } else {
        sw.takerAuth = null;
        sw.dataA = null;
        sw.note = "Settlement didn't go through. The taker can accept again, or the maker can send a new quote.";
        step(sw, "failed", { tx: r.hash, note: r.error });
        sw.status = "quoted";
      }
      break;
    }
    default:
      throw new SwapError("Unknown action");
  }
  save(sw);
  return getSwap(id)!;
}

async function submit(xdrB64: string): Promise<{ ok: boolean; hash?: string; error?: string }> {
  const send = (await (await rpcCall({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: { transaction: xdrB64 } })).json()) as {
    result?: { status: string; hash: string };
    error?: { message?: string };
  };
  if (send.error || !send.result) return { ok: false, error: send.error?.message ?? "Submit failed" };
  const hash = send.result.hash;
  if (send.result.status === "ERROR") return { ok: false, hash, error: "The network rejected the transaction" };
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const g = (await (await rpcCall({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash } })).json()) as { result?: { status: string } };
    if (g.result?.status === "SUCCESS") return { ok: true, hash };
    if (g.result?.status === "FAILED") return { ok: false, hash, error: "The transaction failed on chain" };
  }
  return { ok: false, hash, error: "Timed out waiting for the network" };
}

export const isOpen = (s: Swap) => OPEN_STATUSES.includes(s.status);

