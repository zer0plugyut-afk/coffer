import "server-only";
import { BORROW, DEFAULT_TOKENS, EARN } from "@/lib/config";
import deployment from "@/lib/deployment.json";
import type { IndexedEvent } from "@/lib/client/session";
import { db } from "./db";

/** Symbol for a token contract, including Circle Testnet cUSDC and retired legacy contracts. */
function symOf(c: string): string {
  if (BORROW?.cCircleUsdc === c || BORROW?.cBlendUsdc === c) return "cUSDC";
  const t = DEFAULT_TOKENS.find((x) => x.contract === c);
  if (t) return t.symbol;
  for (const [code, v] of Object.entries((deployment as unknown as { testTokens: Record<string, { legacy?: { confidential: string } }> }).testTokens)) {
    if (v.legacy?.confidential === c) return "c" + code;
  }
  return "?";
}

export type ActivityTag = {
  kind: "earn_deposit" | "earn_withdraw" | "swap" | "borrow_open" | "borrow_topup" | "borrow_repay" | "borrow_payout";
  pair?: [string, string];
  venue?: "blend" | "xoxno";
};

/**
 * Labels activity rows that belong to Borrow, Swap, or Earn, from Coffer's own records (loans, loan_events,
 * swaps, earn_requests) and the contracts involved. Only types, venues, and token symbols, never amounts.
 */
export function tagEvents(address: string, events: IndexedEvent[]): (IndexedEvent & { tag?: ActivityTag })[] {
  const hashes = [...new Set(events.map((e) => e.txHash))];
  if (!hashes.length) return events;
  const q = hashes.map(() => "?").join(",");
  const d = db();

  // 1. Borrow tags (checked before Earn fallback since Borrow and Earn share the same batcher account)
  const borrow = new Map<string, ActivityTag>();
  try {
    const lRows = d
      .prepare(`SELECT id, venue, collateral_asset, debt_asset, open_tx, payout_tx FROM loans WHERE open_tx IN (${q}) OR payout_tx IN (${q})`)
      .all(...hashes, ...hashes) as { id: string; venue: "blend" | "xoxno"; collateral_asset: string; debt_asset: string; open_tx: string; payout_tx: string | null }[];
    for (const r of lRows) {
      const pair: [string, string] = [`c${r.collateral_asset}`, `c${r.debt_asset}`];
      borrow.set(r.open_tx, { kind: "borrow_open", venue: r.venue, pair });
      if (r.payout_tx) borrow.set(r.payout_tx, { kind: "borrow_payout", venue: r.venue, pair });
    }
    const evRows = d
      .prepare(
        `SELECT e.kind, e.tx_hash, l.venue, l.collateral_asset, l.debt_asset
         FROM loan_events e JOIN loans l ON l.id = e.loan_id
         WHERE e.tx_hash IN (${q})`,
      )
      .all(...hashes) as { kind: "open" | "topup" | "repay"; tx_hash: string; venue: "blend" | "xoxno"; collateral_asset: string; debt_asset: string }[];
    for (const r of evRows) {
      const pair: [string, string] = [`c${r.collateral_asset}`, `c${r.debt_asset}`];
      const kind = r.kind === "topup" ? "borrow_topup" : r.kind === "repay" ? "borrow_repay" : "borrow_open";
      borrow.set(r.tx_hash, { kind, venue: r.venue, pair });
    }
  } catch { /* tables not created yet */ }

  // 2. Earn tags
  const earn = new Map<string, ActivityTag["kind"]>();
  try {
    const rows = d.prepare(`SELECT kind, tx_hash, payout_tx FROM earn_requests WHERE tx_hash IN (${q}) OR payout_tx IN (${q})`).all(...hashes, ...hashes) as { kind: string; tx_hash: string; payout_tx: string | null }[];
    for (const r of rows) {
      const k = r.kind === "deposit" ? "earn_deposit" : "earn_withdraw";
      earn.set(r.tx_hash, k);
      if (r.payout_tx) earn.set(r.payout_tx, k);
    }
  } catch { /* table not created yet */ }

  // 3. Swap tags
  const swaps = new Map<string, ActivityTag>();
  try {
    const rows = d.prepare(`SELECT taker, token_a, token_b, settle_tx FROM swaps WHERE settle_tx IN (${q})`).all(...hashes) as { taker: string; token_a: string; token_b: string; settle_tx: string }[];
    for (const r of rows) {
      const a = symOf(r.token_a), b = symOf(r.token_b);
      swaps.set(r.settle_tx, { kind: "swap", pair: r.taker === address ? [a, b] : [b, a] });
    }
  } catch { /* table not created yet */ }

  return events.map((e) => {
    const b = borrow.get(e.txHash);
    if (b) return { ...e, tag: b };
    const s = swaps.get(e.txHash);
    if (s) return { ...e, tag: s };
    let k = earn.get(e.txHash);
    // Fallback on the contract involved: private sends to or from the Earn batcher (only if not Circle cUSDC).
    if (!k && EARN?.batcher && e.contract !== BORROW?.cCircleUsdc && e.contract !== BORROW?.cBlendUsdc && (e.to === EARN.batcher || e.from === EARN.batcher)) {
      const shares = e.contract === EARN.cEarn || e.contract === EARN.venues.blend.shareToken || e.contract === EARN.venues.defindex.shareToken;
      k = e.to === EARN.batcher ? (shares ? "earn_withdraw" : "earn_deposit") : shares ? "earn_deposit" : "earn_withdraw";
    }
    return k ? { ...e, tag: { kind: k } } : e;
  });
}
