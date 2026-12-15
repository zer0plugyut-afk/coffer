import { db } from "@/lib/server/db";
import { ensureIndexed } from "@/lib/server/indexer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** When each indexed cXLM transaction closed (tx hash → ISO time), for showing times in the viewer's timezone. */
export async function GET() {
  await ensureIndexed();
  const rows = db().prepare("SELECT DISTINCT tx_hash, closed_at FROM events ORDER BY ledger DESC LIMIT 5000").all() as { tx_hash: string; closed_at: string | null }[];
  return Response.json(Object.fromEntries(rows.map((r) => [r.tx_hash, r.closed_at])));
}
