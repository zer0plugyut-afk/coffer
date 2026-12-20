import "server-only";
import { DEFAULT_TOKENS, EARN } from "@/lib/config";
import deployment from "@/lib/deployment.json";

/** Symbol for a token contract, including the retired cUSDC / cUSDT kept under "legacy" in deployment.json. */
function symOf(c: string): string {
  const t = DEFAULT_TOKENS.find((x) => x.contract === c);
  if (t) return t.symbol;
  for (const [code, v] of Object.entries((deployment as unknown as { testTokens: Record<string, { legacy?: { confidential: string } }> }).testTokens)) if (v.legacy?.confidential === c) return "c" + code;
  return "?";
}
import type { IndexedEvent } from "@/lib/client/session";
import { db } from "./db";

export type ActivityTag = { kind: "earn_deposit" | "earn_withdraw" | "swap"; pair?: [string, string] };

/**
 * Labels activity rows that belong to Earn or Swap, from Coffer's own records (earn_requests, swaps) and the
 * contracts involved (the Earn batcher, the swap settler). Only types and token symbols, never amounts.
 */
export function tagEvents(address: string, events: IndexedEvent[]): (IndexedEvent & { tag?: ActivityTag })[] {
  const hashes = [...new Set(events.map((e) => e.txHash))];
  if (!hashes.length) return events;
  const q = hashes.map(() => "?").join(",");
  const d = db();
  const earn = new Map<string, ActivityTag["kind"]>();
  try {
    const rows = d.prepare(`SELECT kind, tx_hash, payout_tx FROM earn_requests WHERE tx_hash IN (${q}) OR payout_tx IN (${q})`).all(...hashes, ...hashes) as { kind: string; tx_hash: string; payout_tx: string | null }[];
    for (const r of rows) {
      const k = r.kind === "deposit" ? "earn_deposit" : "earn_withdraw";
      earn.set(r.tx_hash, k);
      if (r.payout_tx) earn.set(r.payout_tx, k);
    }
  } catch { /* table not created yet */ }
  const swaps = new Map<string, ActivityTag>();
  try {
    const rows = d.prepare(`SELECT taker, token_a, token_b, settle_tx FROM swaps WHERE settle_tx IN (${q})`).all(...hashes) as { taker: string; token_a: string; token_b: string; settle_tx: string }[];
    for (const r of rows) {
      const a = symOf(r.token_a), b = symOf(r.token_b);
      swaps.set(r.settle_tx, { kind: "swap", pair: r.taker === address ? [a, b] : [b, a] });
    }
  } catch { /* table not created yet */ }
  return events.map((e) => {
    const s = swaps.get(e.txHash);
    if (s) return { ...e, tag: s };
    let k = earn.get(e.txHash);
    // Fallback on the contract involved: private sends to or from the Earn batcher.
    if (!k && EARN?.batcher && (e.to === EARN.batcher || e.from === EARN.batcher)) {
      const shares = e.contract === EARN.cEarn || e.contract === EARN.venues.blend.shareToken || e.contract === EARN.venues.defindex.shareToken;
      k = e.to === EARN.batcher ? (shares ? "earn_withdraw" : "earn_deposit") : shares ? "earn_deposit" : "earn_withdraw";
    }
    return k ? { ...e, tag: { kind: k } } : e;
  });
}
