import { isG } from "@/lib/config";
import { EarnError, earnOverview, submitEarn, type SubmitEarn } from "@/lib/server/earn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Live Blend & DeFindex venue stats, DefiLlama history, recent batch totals, and an account's own Earn requests. */
export async function GET(req: Request) {
  const address = new URL(req.url).searchParams.get("address");
  return Response.json(await earnOverview(address && isG(address) ? address : null));
}

/** Register a private transfer to the Earn batcher as a deposit or a withdrawal for Blend or DeFindex. */
export async function POST(req: Request) {
  try {
    return Response.json(submitEarn((await req.json()) as SubmitEarn));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: e instanceof EarnError ? e.status : 500 });
  }
}
