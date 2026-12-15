import { server } from "@/lib/server/chain";
import { ensureIndexed, indexStats } from "@/lib/server/indexer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  void ensureIndexed();
  const latest = await server.getLatestLedger().catch(() => null);
  return Response.json({ ok: true, network: "testnet", latestLedger: latest?.sequence ?? null, index: indexStats() });
}
