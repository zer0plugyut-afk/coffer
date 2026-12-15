/**
 * Amount moved by each merge ("Moved to spendable"). A merge folds everything in the pending (receiving) balance into
 * spendable. The pending balance is the sum of shields (public amounts) and private payments received (decrypted with
 * the viewing key) since the previous merge, so the moved amount can be rebuilt from the account's history.
 * A merge gets no amount when part of that history can't be read (an incoming private payment we can't decrypt, or
 * history that starts before the account's setup), so a wrong number is never shown.
 */
export type MergeEvent = {
  id: string; contract: string; ledger: number; type: string;
  from: string | null; to: string | null; account: string | null; amount: bigint | null;
};

/** merge event id → stroops moved, or null when it can't be derived. */
export function mergeAmounts(events: MergeEvent[], me: string): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  const byToken = new Map<string, MergeEvent[]>();
  // Oldest first. Event ids sort in ledger/operation order within a contract.
  const asc = [...events].sort((a, b) => a.ledger - b.ledger || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const e of asc) {
    if (!byToken.has(e.contract)) byToken.set(e.contract, []);
    byToken.get(e.contract)!.push(e);
  }
  for (const list of byToken.values()) {
    let pending = 0n;
    // Unknown until the account's setup (or a merge, which leaves pending at 0) is seen.
    let known = false;
    for (const e of list) {
      const mine = e.account === me || e.from === me || e.to === me;
      if (!mine) continue;
      if (e.type === "register" && (e.account === me || e.from === me)) {
        pending = 0n;
        known = true;
      } else if (e.type === "deposit" && e.to === me) {
        if (e.amount === null) known = false;
        else pending += e.amount;
      } else if ((e.type === "transfer" || e.type === "spender_transfer") && e.to === me) {
        if (e.amount === null) known = false;
        else pending += e.amount;
      } else if (e.type === "merge" && (e.account === me || e.from === me)) {
        out[e.id] = known ? pending.toString() : null;
        pending = 0n;
        known = true;
      } else if (e.type === "clawback" && (e.account === me || e.from === me)) {
        pending = 0n;
      }
    }
  }
  return out;
}
