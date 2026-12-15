import { randomUUID } from "node:crypto";
import { CONTRACTS, isCofferToken, isG } from "@/lib/config";
import { db } from "@/lib/server/db";
import { checkPreparedCall, getSafe, ownersCallArgs, proposalJson, verifyOwnerSig, type ProposalRow } from "@/lib/server/safes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KINDS = new Set(["register", "send", "shield", "unshield", "merge", "public-send", "owners"]);

export async function GET(_req: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  const rows = db().prepare("SELECT * FROM safe_proposals WHERE safe = ? ORDER BY created_at DESC").all(address) as ProposalRow[];
  return Response.json(rows.map(proposalJson));
}

/** A co-signer proposes a prepared Safe call and signs it in the same step. */
export async function POST(req: Request, ctx: { params: Promise<{ address: string }> }) {
  const { address } = await ctx.params;
  const safe = getSafe(address);
  if (!safe) return Response.json({ error: "Unknown Safe" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as {
    kind?: string; to?: string | null; sealed?: string | null; proposer?: string; signature?: string;
    call?: { func: string; auth: string; preimage: string; payload: string; expiresAtLedger: number }; token?: string;
  };
  const owners = JSON.parse(safe.owners) as string[];
  if (!b.kind || !KINDS.has(b.kind)) return Response.json({ error: "Unknown action" }, { status: 400 });
  if (!b.proposer || !isG(b.proposer) || !owners.includes(b.proposer)) return Response.json({ error: "Only a co-signer can propose" }, { status: 403 });
  if (!b.call) return Response.json({ error: "Missing call" }, { status: 400 });
  const bad = checkPreparedCall(address, b.call);
  if (bad) return Response.json({ error: bad }, { status: 400 });
  const ownersCall = ownersCallArgs(b.call) !== null;
  if ((b.kind === "owners") !== ownersCall) return Response.json({ error: "The action doesn't match the call." }, { status: 400 });
  if (!b.signature || !verifyOwnerSig(b.proposer, b.call.payload, b.signature)) return Response.json({ error: "Your signature doesn't match" }, { status: 400 });
  if ((b.sealed?.length ?? 0) > 2000) return Response.json({ error: "Preview too large" }, { status: 400 });
  const id = randomUUID();
  const now = Date.now();
  db().prepare(
    `INSERT INTO safe_proposals (id, safe, kind, to_addr, sealed, call, proposer, signatures, rejections, status, expires_at_ledger, created_at, updated_at, token)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(id, address, b.kind, b.to ?? null, b.sealed ?? null, JSON.stringify(b.call), b.proposer, JSON.stringify({ [b.proposer]: b.signature }), "{}", "pending", b.call.expiresAtLedger, now, now, b.token && isCofferToken(b.token) ? b.token : CONTRACTS.token);
  return Response.json(proposalJson(db().prepare("SELECT * FROM safe_proposals WHERE id = ?").get(id) as ProposalRow));
}
