import "server-only";
import { randomBytes } from "node:crypto";
import { DEFAULT_TOKENS } from "@/lib/config";
import { db } from "./db";
import { ensureIndexed } from "./indexer";

/** A shared payment proof, as stored. `proof` is the same JSON a "Download JSON" file holds. */
export type ProofPayload = {
  type: "coffer-proof";
  network: "testnet";
  token: string;
  role: "sender" | "recipient";
  request: { pR: { x: string; y: string }; nu: string };
  bundle: { circuitId: "disclose_sender" | "disclose_recipient"; refE: { ledger: number; id: string; txHash: string }; proof: string; rDisc: { x: string; y: string }; vTildeDisc: string };
  /** Secret half of the one-time request the sharer made for this link. Whoever has the link can read this one amount. */
  receiptKey: string;
};

const HEX = /^[0-9a-fA-F]+$/;
const hex = (v: unknown, min = 1, max = 100_000): v is string => typeof v === "string" && v.length >= min && v.length <= max && HEX.test(v.replace(/^0x/, ""));
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

type EventRow = { id: string; contract: string; ledger: number; closed_at: string | null; tx_hash: string; type: string; a1: string | null; a2: string | null; a3: string | null; topic_xdr: string; value_xdr: string };

/** Check the shape of a proof and that its transfer is a real private transfer Coffer has seen on Stellar. */
export async function validateProof(body: unknown): Promise<{ ok: true; payload: ProofPayload; event: EventRow; sender: string; recipient: string } | { ok: false; error: string }> {
  if (!isObj(body)) return { ok: false, error: "That isn't a Coffer proof." };
  const { token, role, request, bundle, receiptKey } = body as Record<string, unknown>;
  const tk = DEFAULT_TOKENS.find((t) => t.contract === token);
  if (body.type !== "coffer-proof" || body.network !== "testnet" || !tk) return { ok: false, error: "That isn't a Coffer proof for a supported token." };
  if (role !== "sender" && role !== "recipient") return { ok: false, error: "Unknown proof role." };
  if (!isObj(request) || !isObj(request.pR) || !hex(request.pR.x, 1, 80) || !hex(request.pR.y, 1, 80) || !hex(request.nu, 1, 80)) return { ok: false, error: "The proof's request is incomplete." };
  if (!isObj(bundle) || !isObj(bundle.refE) || !isObj(bundle.rDisc)) return { ok: false, error: "The proof is incomplete." };
  const circuit = role === "sender" ? "disclose_sender" : "disclose_recipient";
  if (bundle.circuitId !== circuit) return { ok: false, error: "The proof type doesn't match its role." };
  const ref = bundle.refE as Record<string, unknown>;
  if (!Number.isInteger(ref.ledger) || typeof ref.id !== "string" || ref.id.length > 200 || typeof ref.txHash !== "string" || !/^[0-9a-fA-F]{64}$/.test(ref.txHash)) return { ok: false, error: "The proof doesn't point to a valid transaction." };
  if (!hex(bundle.proof, 64) || !hex(bundle.vTildeDisc, 1, 80) || !hex(bundle.rDisc.x, 1, 80) || !hex(bundle.rDisc.y, 1, 80)) return { ok: false, error: "The proof data is malformed." };
  if (!hex(receiptKey, 1, 80)) return { ok: false, error: "The proof is missing its receipt key." };

  await ensureIndexed();
  const ev = db()
    .prepare("SELECT * FROM events WHERE tx_hash = ? AND contract = ? AND type IN ('transfer','spender_transfer') ORDER BY ledger DESC LIMIT 1")
    .get(ref.txHash.toLowerCase(), tk.contract) as EventRow | undefined;
  if (!ev) return { ok: false, error: "That private transfer isn't on Stellar Testnet for this token." };
  if (ev.ledger !== ref.ledger) return { ok: false, error: "The proof's ledger doesn't match the transaction." };
  const sender = ev.type === "spender_transfer" ? ev.a2 : ev.a1;
  const recipient = ev.type === "spender_transfer" ? ev.a3 : ev.a2;
  return { ok: true, payload: body as unknown as ProofPayload, event: ev, sender: sender ?? "", recipient: recipient ?? "" };
}

const newId = () => randomBytes(10).toString("base64url"); // 14 URL-safe characters

const hits: number[] = [];
/** At most 40 new proofs a minute from this server, to keep the table from being flooded. */
export function proofRateOk(): boolean {
  const now = Date.now();
  while (hits.length && now - hits[0]! > 60_000) hits.shift();
  if (hits.length >= 40) return false;
  hits.push(now);
  return true;
}

export function saveProof(v: { payload: ProofPayload; event: EventRow; sender: string; recipient: string }, amountDisplay: string | null): string {
  const tk = DEFAULT_TOKENS.find((t) => t.contract === v.payload.token)!;
  const id = newId();
  db()
    .prepare("INSERT INTO disclosure_proofs (id, tx_hash, token_symbol, token_contract, role, amount_display, sender_address, recipient_address, proof_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(id, v.event.tx_hash, tk.symbol, tk.contract, v.payload.role, amountDisplay, v.sender, v.recipient, JSON.stringify(v.payload), Date.now());
  return id;
}

export function getProof(id: string) {
  if (!/^[A-Za-z0-9_-]{8,24}$/.test(id)) return null;
  const r = db().prepare("SELECT * FROM disclosure_proofs WHERE id = ?").get(id) as
    | { id: string; tx_hash: string; token_symbol: string; token_contract: string; role: string; amount_display: string | null; sender_address: string; recipient_address: string; proof_json: string; created_at: number }
    | undefined;
  if (!r) return null;
  const tk = DEFAULT_TOKENS.find((t) => t.contract === r.token_contract);
  const ev = db()
    .prepare("SELECT * FROM events WHERE tx_hash = ? AND contract = ? AND type IN ('transfer','spender_transfer') LIMIT 1")
    .get(r.tx_hash, r.token_contract) as EventRow | undefined;
  return {
    id: r.id,
    createdAt: new Date(r.created_at).toISOString(),
    txHash: r.tx_hash,
    token: { contract: r.token_contract, symbol: r.token_symbol, underlyingSymbol: tk?.underlyingSymbol ?? r.token_symbol.replace(/^c/, "") },
    role: r.role as "sender" | "recipient",
    amountDisplay: r.amount_display,
    sender: r.sender_address,
    recipient: r.recipient_address,
    closedAt: ev?.closed_at ?? null,
    ledger: ev?.ledger ?? null,
    /** The event as Coffer copied it from Stellar, used only when Stellar RPC no longer has it (after about 7 days). */
    event: ev ? { id: ev.id, ledger: ev.ledger, txHash: ev.tx_hash, topic: JSON.parse(ev.topic_xdr) as string[], value: ev.value_xdr } : null,
    proof: JSON.parse(r.proof_json) as ProofPayload,
  };
}
