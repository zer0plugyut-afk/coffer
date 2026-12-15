import { CONTRACTS, isG } from "@/lib/config";
import { SwapError, listSwaps, makerAddresses, postIntent, type PostIntent } from "@/lib/server/swaps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Swap config, plus an account's own swaps (and incoming requests when it is a market maker). Amounts are sealed. */
export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address");
  const makers = makerAddresses();
  if (!address || !isG(address)) return Response.json({ swapContract: CONTRACTS.swap, makers, asTaker: [], asMaker: [], isMaker: false });
  const { asTaker, asMaker } = listSwaps(address);
  return Response.json({ swapContract: CONTRACTS.swap, makers, isMaker: makers.includes(address), asTaker, asMaker });
}

/** Post a swap request (intent). */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as PostIntent;
    return Response.json(postIntent(body));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: e instanceof SwapError ? e.status : 500 });
  }
}
