import { rpcCall } from "@/lib/server/chain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Submit a signed transaction (base64 XDR) and wait up to ~40s for it to land. */
export async function POST(req: Request) {
  const { xdr } = (await req.json().catch(() => ({}))) as { xdr?: string };
  if (!xdr) return Response.json({ error: "Missing transaction" }, { status: 400 });
  const send = (await (await rpcCall({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: { transaction: xdr } })).json()) as {
    result?: { status: string; hash: string; errorResultXdr?: string };
    error?: { message?: string };
  };
  if (send.error || !send.result) return Response.json({ error: send.error?.message ?? "Submit failed" }, { status: 400 });
  if (send.result.status === "ERROR") return Response.json({ error: "The network rejected this transaction", hash: send.result.hash }, { status: 400 });
  const hash = send.result.hash;
  for (let i = 0; i < 20; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const t = (await (await rpcCall({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: { hash } })).json()) as { result?: { status: string } };
    const s = t.result?.status;
    if (s === "SUCCESS") return Response.json({ hash, status: s });
    if (s === "FAILED") return Response.json({ error: "Transaction failed on chain", hash }, { status: 400 });
  }
  return Response.json({ hash, status: "PENDING" });
}
