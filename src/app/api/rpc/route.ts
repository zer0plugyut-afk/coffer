import { rpcCall } from "@/lib/server/chain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Coffer's Stellar RPC gateway. The browser's Stellar SDK points here instead of the public RPC, so every chain
 * read and every transaction goes through Coffer's server. Only the methods a wallet needs are allowed.
 */
const ALLOWED = new Set([
  "getHealth", "getLatestLedger", "getNetwork", "getVersionInfo", "getFeeStats", "getLedgerEntries",
  "getEvents", "getTransaction", "getTransactions", "simulateTransaction", "sendTransaction",
]);

export async function POST(req: Request) {
  let body: { method?: string; id?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Bad request" } }, { status: 400 });
  }
  if (!body.method || !ALLOWED.has(body.method)) {
    return Response.json({ jsonrpc: "2.0", id: body.id ?? null, error: { code: -32601, message: "Method not allowed" } }, { status: 400 });
  }
  const upstream = await rpcCall(body);
  return new Response(await upstream.text(), { status: upstream.status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
