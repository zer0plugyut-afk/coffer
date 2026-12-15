import { rpcCall } from "@/lib/server/chain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Simulate a Soroban transaction (base64 XDR) and return the RPC's simulation result. */
export async function POST(req: Request) {
  const { xdr } = (await req.json().catch(() => ({}))) as { xdr?: string };
  if (!xdr) return Response.json({ error: "Missing transaction" }, { status: 400 });
  const r = await rpcCall({ jsonrpc: "2.0", id: 1, method: "simulateTransaction", params: { transaction: xdr } });
  const j = (await r.json()) as { result?: unknown; error?: { message?: string } };
  if (j.error) return Response.json({ error: j.error.message ?? "Simulation failed" }, { status: 400 });
  return Response.json(j.result);
}
