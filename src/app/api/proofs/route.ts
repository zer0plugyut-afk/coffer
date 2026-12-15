import { proofRateOk, saveProof, validateProof } from "@/lib/server/proofs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Save a payment proof and return its shareable link path. The proof itself is checked again by whoever opens the link. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 200_000) return Response.json({ error: "That proof is too large." }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ error: "That isn't a Coffer proof." }, { status: 400 });
  }
  const proof = (body as { proof?: unknown } | null)?.proof ?? body;
  const amountDisplay = typeof (body as { amountDisplay?: unknown } | null)?.amountDisplay === "string" ? (body as { amountDisplay: string }).amountDisplay.slice(0, 40) : null;
  if (!proofRateOk()) return Response.json({ error: "Too many proofs just now. Try again in a minute." }, { status: 429 });
  const v = await validateProof(proof);
  if (!v.ok) return Response.json({ error: v.error }, { status: 422 });
  const id = saveProof(v, amountDisplay);
  return Response.json({ id, path: `/proof/${id}` }, { status: 201 });
}
