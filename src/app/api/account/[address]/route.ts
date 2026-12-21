import { BORROW_USDC_TOKEN, isC, isG } from "@/lib/config";
import { confidentialAccount, horizonAccount, sacBalance } from "@/lib/server/chain";
import { db } from "@/lib/server/db";
import { tagEvents } from "@/lib/server/activity-tags";
import { ensureIndexed, eventsFor } from "@/lib/server/indexer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Everything public about one account: public balances, whether it is set up for each confidential token, and its
 * indexed confidential activity. Amounts inside private transfers stay encrypted; the browser decrypts its own.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  if (!isG(address) && !isC(address)) return Response.json({ error: "Not a Stellar address" }, { status: 400 });
  await ensureIndexed();
  const tokens = db().prepare("SELECT contract, symbol, underlying FROM tokens").all() as { contract: string; symbol: string; underlying: string }[];
  const confTokens = tokens.some((t) => t.contract === BORROW_USDC_TOKEN.contract) ? tokens : [...tokens, { contract: BORROW_USDC_TOKEN.contract, symbol: BORROW_USDC_TOKEN.symbol, underlying: BORROW_USDC_TOKEN.underlying }];
  const [acct, conf, xlm] = await Promise.all([
    isG(address) ? horizonAccount(address).catch(() => null) : Promise.resolve(null),
    Promise.all(confTokens.map(async (t) => ({ token: t.contract, symbol: t.symbol, account: await confidentialAccount(t.contract, address).catch(() => null) }))),
    isC(address) ? sacBalance(tokens.find((t) => t.symbol === "cXLM")!.underlying, address).catch(() => null) : Promise.resolve(null),
  ]);
  const balances: { code: string; issuer: string | null; amount: string }[] = acct ? acct.balances : xlm !== null ? [{ code: "XLM", issuer: null, amount: xlm.toString() }] : [];
  // Public token balances read through each token's contract (Tidepool USDC / USDT via their Stellar Asset Contracts,
  // EURC / WBTC from Coffer's SEP-41 test tokens), so G and C accounts read the same way.
  const extra = await Promise.all(
    tokens.filter((t) => t.symbol !== "cXLM").map(async (t) => ({ code: t.symbol.replace(/^c/, ""), issuer: null, amount: ((await sacBalance(t.underlying, address).catch(() => null)) ?? 0n).toString() })),
  );
  balances.push(...extra);
  return Response.json({
    address,
    funded: isG(address) ? acct !== null : true,
    balances,
    confidential: conf.map((c) => ({ token: c.token, symbol: c.symbol, registered: c.account !== null, auditorId: c.account?.auditorId ?? null })),
    events: tagEvents(address, eventsFor(address)),
  });
}
