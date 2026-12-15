import { getSafe, readSafeConfig, safeJson } from "@/lib/server/safes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One Safe: what Coffer has on record (including the locked key vault) plus its live on-chain config. */
export async function GET(_req: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  const row = getSafe(address);
  const chain = await readSafeConfig(address).catch(() => null);
  if (!row && !chain) return Response.json({ error: "No Coffer Safe at this address" }, { status: 404 });
  // Keep the record in step with the chain (for example after a co-signer change executed elsewhere).
  if (row && chain && (JSON.stringify(chain.owners) !== JSON.stringify(JSON.parse(row.owners)) || chain.threshold !== row.threshold)) {
    const { db } = await import("@/lib/server/db");
    db().prepare("UPDATE safe_accounts SET owners = ?, threshold = ? WHERE address = ?").run(JSON.stringify(chain.owners), chain.threshold, address);
    row.owners = JSON.stringify(chain.owners);
    row.threshold = chain.threshold;
  }
  return Response.json({ record: row ? safeJson(row, true) : null, chain });
}
