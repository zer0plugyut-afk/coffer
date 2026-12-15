import { getPrices } from "@/lib/server/prices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** USD prices (mainnet) for XLM, USDC, EURC, WBTC and USDT, with 24h change and a 7-day sparkline. Cached ~60s on the server. */
export async function GET() {
  const book = await getPrices();
  return Response.json(book, { headers: { "cache-control": "no-store" } });
}
