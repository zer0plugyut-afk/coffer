import { getProof } from "@/lib/server/proofs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One stored proof with its transaction details. Public: the link is the access. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const p = getProof(id);
  if (!p) return Response.json({ error: "This proof link doesn't exist." }, { status: 404 });
  return Response.json(p, { headers: { "cache-control": "no-store" } });
}
