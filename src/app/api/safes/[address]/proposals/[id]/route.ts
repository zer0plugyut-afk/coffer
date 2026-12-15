import { db } from "@/lib/server/db";
import { getSafe, proposalJson, syncSafeConfig, txExecutesProposal, verifyOwnerSig, verifyRejectSig, type ProposalRow } from "@/lib/server/safes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Update one proposal:
 *   approve  — a co-signer's signature over the Safe authorization payload (checked here and again on chain)
 *   reject   — a co-signer's signed rejection; enough rejections that the threshold can't be met closes it
 *   executed — the submitted transaction hash; recorded once it is confirmed on chain with this proposal's authorization
 */
export async function POST(req: Request, ctx: { params: Promise<{ address: string; id: string }> }) {
  const { address, id } = await ctx.params;
  const safe = getSafe(address);
  const row = db().prepare("SELECT * FROM safe_proposals WHERE id = ? AND safe = ?").get(id, address) as ProposalRow | undefined;
  if (!safe || !row) return Response.json({ error: "Not found" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as { action?: string; owner?: string; signature?: string; hash?: string };
  const owners = JSON.parse(safe.owners) as string[];
  const call = JSON.parse(row.call) as { payload: string; auth: string };
  const sigs = JSON.parse(row.signatures) as Record<string, string>;
  const rej = JSON.parse(row.rejections) as Record<string, string>;
  const save = (fields: Record<string, unknown>) => {
    const keys = Object.keys(fields);
    db().prepare(`UPDATE safe_proposals SET ${keys.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`).run(...(keys.map((k) => fields[k]) as never[]), Date.now(), id);
    return Response.json(proposalJson(db().prepare("SELECT * FROM safe_proposals WHERE id = ?").get(id) as ProposalRow));
  };
  if (b.action === "executed") {
    if (!b.hash || !/^[0-9a-f]{64}$/.test(b.hash)) return Response.json({ error: "Missing hash" }, { status: 400 });
    if (row.status === "executed") return Response.json(proposalJson(row));
    const r = await txExecutesProposal(b.hash, call.auth);
    if (r !== "ok") return Response.json({ error: r === "pending" ? "Not confirmed yet" : r === "failed" ? "That transaction failed" : "That transaction isn't this proposal" }, { status: 400 });
    // A co-signer change takes effect on chain; update Coffer's record of the Safe's co-signers and threshold.
    if (row.kind === "owners") await syncSafeConfig(address).catch(() => undefined);
    return save({ status: "executed", exec_hash: b.hash, executed_by: b.owner && owners.includes(b.owner) ? b.owner : null });
  }
  if (row.status !== "pending") return Response.json({ error: "This proposal is closed" }, { status: 409 });
  if (!b.owner || !owners.includes(b.owner)) return Response.json({ error: "Only a co-signer can do that" }, { status: 403 });
  if (b.action === "approve") {
    if (!b.signature || !verifyOwnerSig(b.owner, call.payload, b.signature)) return Response.json({ error: "Your signature doesn't match" }, { status: 400 });
    delete rej[b.owner];
    return save({ signatures: JSON.stringify({ ...sigs, [b.owner]: b.signature }), rejections: JSON.stringify(rej) });
  }
  if (b.action === "reject") {
    if (!b.signature || !verifyRejectSig(b.owner, id, b.signature)) return Response.json({ error: "Your signature doesn't match" }, { status: 400 });
    delete sigs[b.owner];
    const next = { ...rej, [b.owner]: b.signature };
    const closed = Object.keys(next).length > owners.length - safe.threshold;
    return save({ signatures: JSON.stringify(sigs), rejections: JSON.stringify(next), status: closed ? "rejected" : "pending" });
  }
  return Response.json({ error: "Unknown action" }, { status: 400 });
}
