import { SwapError, actOnSwap, getSwap, type SwapAction } from "@/lib/server/swaps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = getSwap(id);
  return s ? Response.json(s) : Response.json({ error: "Swap not found" }, { status: 404 });
}

/** quote | decline | cancel | accept | settle */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = (await req.json()) as SwapAction;
    return Response.json(await actOnSwap(id, body));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: e instanceof SwapError ? e.status : 500 });
  }
}
