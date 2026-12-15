import { isC, isG } from "@/lib/config";
import { db } from "@/lib/server/db";
import { getSafe, readSafeConfig, registerSafeAuditor, safeJson, type SafeRow } from "@/lib/server/safes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Safes on record. `?owner=G…` lists the Safes that account co-signs. */
export async function GET(req: Request) {
  const owner = new URL(req.url).searchParams.get("owner");
  const rows = db().prepare("SELECT * FROM safe_accounts ORDER BY created_at DESC").all() as SafeRow[];
  const list = rows.map((r) => safeJson(r)).filter((s) => !owner || s.owners.includes(owner));
  return Response.json(list);
}

/**
 * Record a newly deployed Safe. The server checks the contract on chain (Coffer Safe wasm, owners, threshold), then
 * registers the Safe's own auditor key in Coffer's auditor registry under the next free auditor id.
 * `vault` holds the Safe's keys, locked in the browser with the Safe's secret key; the server never sees them.
 */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { address?: string; auditorKey?: string; vault?: string; createdTx?: string; creator?: string };
  if (!b.address || !isC(b.address)) return Response.json({ error: "Not a Safe address" }, { status: 400 });
  if (!b.auditorKey || !/^[0-9a-f]{128}$/.test(b.auditorKey)) return Response.json({ error: "Missing auditor key" }, { status: 400 });
  if (!b.vault || b.vault.length > 4000) return Response.json({ error: "Missing Safe keys" }, { status: 400 });
  if (!b.creator || !isG(b.creator)) return Response.json({ error: "Missing creator" }, { status: 400 });
  const existing = getSafe(b.address);
  if (existing) return Response.json(safeJson(existing));
  const cfg = await readSafeConfig(b.address);
  if (!cfg) return Response.json({ error: "No Coffer Safe at this address on Testnet" }, { status: 404 });
  if (!cfg.owners.includes(b.creator)) return Response.json({ error: "Only a co-signer can add this Safe" }, { status: 403 });
  try {
    const reg = await registerSafeAuditor(b.auditorKey);
    db().prepare(
      `INSERT INTO safe_accounts (address, name, threshold, owners, creator, auditor_id, auditor_key, auditor_tx, vault, created_tx, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(b.address, cfg.name || "Safe", cfg.threshold, JSON.stringify(cfg.owners), b.creator, reg.id, b.auditorKey, reg.hash, b.vault, b.createdTx ?? null, Date.now());
    return Response.json(safeJson(getSafe(b.address)!));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Couldn't register the Safe's auditor" }, { status: 502 });
  }
}
