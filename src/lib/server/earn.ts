import "server-only";
import { Asset, BASE_FEE, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { EARN, NETWORK, isG } from "@/lib/config";
import { MIN_DEPOSIT, verifyEarnMessage, type EarnBatch, type EarnKind, type EarnRequest, type EarnResponse, type EarnStats } from "@/lib/earn-core";
import type { Sealed } from "@/lib/swap-core";
import { db } from "./db";
import { HORIZON_URL } from "./env";

export class EarnError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

type ReqRow = { id: string; kind: EarnKind; user: string; tx_hash: string; seal: string | null; payout_seal: string | null; payout_tx: string | null; batch_id: string | null; status: EarnRequest["status"]; steps: string; note: string | null; created_at: number; updated_at: number };
type StatRow = { ts: number; total_assets: number; share_price: number; supply_apy: number; borrow_apy: number; utilization: number };

const toStat = (r: StatRow): EarnStats => ({ ts: r.ts, totalAssets: r.total_assets, sharePrice: r.share_price, supplyApy: r.supply_apy, borrowApy: r.borrow_apy, utilization: r.utilization });
/** Never returns the plaintext amounts the batcher keeps; only the seals made to the user's own viewing key. */
const toReq = (r: ReqRow): EarnRequest => ({
  id: r.id, kind: r.kind, user: r.user, txHash: r.tx_hash, seal: r.seal ? (JSON.parse(r.seal) as Sealed) : null, payoutSeal: r.payout_seal ? (JSON.parse(r.payout_seal) as Sealed) : null,
  payoutTx: r.payout_tx, batchId: r.batch_id, status: r.status, steps: JSON.parse(r.steps), note: r.note, createdAt: r.created_at, updatedAt: r.updated_at,
});

export function earnOverview(address: string | null): EarnResponse {
  const d = db();
  const latest = d.prepare("SELECT * FROM earn_stats ORDER BY ts DESC LIMIT 1").get() as StatRow | undefined;
  const rows = d.prepare("SELECT * FROM earn_stats WHERE ts > ? ORDER BY ts").all(Date.now() - 30 * 86_400_000) as StatRow[];
  const step = Math.max(1, Math.ceil(rows.length / 240));
  const history = rows.filter((_, i) => i % step === 0 || i === rows.length - 1).map(toStat);
  const requests = address ? (d.prepare("SELECT * FROM earn_requests WHERE user = ? ORDER BY created_at DESC LIMIT 200").all(address) as ReqRow[]).map(toReq) : [];
  const batches = (d.prepare("SELECT id, kind, total, status, created_at, updated_at FROM earn_batches ORDER BY created_at DESC LIMIT 40").all() as { id: string; kind: EarnKind; total: string; status: string; created_at: number; updated_at: number }[])
    .map((b): EarnBatch => ({ id: b.id, kind: b.kind, total: b.total, status: b.status, createdAt: b.created_at, updatedAt: b.updated_at }));
  return { stats: latest ? toStat(latest) : null, history, requests, batches };
}

export type SubmitEarn = { kind: EarnKind; user: string; txHash: string; seal: Sealed; ts: number; sig: string };

export function submitEarn(p: SubmitEarn): EarnRequest {
  if (p.kind !== "deposit" && p.kind !== "redeem") throw new EarnError("Unknown request");
  if (!isG(p.user)) throw new EarnError("Bad account");
  if (!/^[0-9a-f]{64}$/.test(p.txHash ?? "")) throw new EarnError("Bad transaction hash");
  if (!p.seal || typeof p.seal.R !== "string" || typeof p.seal.c !== "string" || typeof p.seal.n !== "string") throw new EarnError("Missing amount seal");
  if (!verifyEarnMessage(p.user, p.kind, p.txHash, p.ts, p.sig)) throw new EarnError("Signature check failed", 401);
  const d = db();
  if (d.prepare("SELECT 1 FROM earn_requests WHERE tx_hash = ?").get(p.txHash)) throw new EarnError("That transaction is already in Earn", 409);
  const id = crypto.randomUUID();
  const t = Date.now();
  d.prepare("INSERT INTO earn_requests (id, kind, user, tx_hash, seal, status, steps, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(id, p.kind, p.user, p.txHash, JSON.stringify(p.seal), "submitted", JSON.stringify([{ s: "submitted", at: t, tx: p.txHash }]), t, t);
  return toReq(d.prepare("SELECT * FROM earn_requests WHERE id = ?").get(id) as ReqRow);
}

const FAUCET_AMOUNT = "100";
const FAUCET_EVERY = 60 * 60_000;
const ipHits = new Map<string, number[]>();

/** Test USDC (Tidepool's Testnet USDC on Stellar) from Coffer's operator float. One claim per account per hour. */
export async function earnFaucet(address: string, ip: string): Promise<{ hash: string; amount: string }> {
  if (!isG(address)) throw new EarnError("Enter a Stellar account that starts with G");
  const hits = (ipHits.get(ip) ?? []).filter((x) => Date.now() - x < FAUCET_EVERY);
  if (hits.length >= 10) throw new EarnError("Too many faucet claims from here. Try again later.", 429);
  const d = db();
  const last = d.prepare("SELECT last_at FROM earn_faucet WHERE address = ?").get(address) as { last_at: number } | undefined;
  if (last && Date.now() - last.last_at < FAUCET_EVERY) {
    const mins = Math.ceil((FAUCET_EVERY - (Date.now() - last.last_at)) / 60_000);
    throw new EarnError(`You already got test USDC. Try again in ${mins} min.`, 429);
  }
  const secret = process.env.COFFER_OPERATOR_SECRET;
  if (!secret) throw new EarnError("The faucet isn't set up on this server.", 503);
  const hz = new Horizon.Server(HORIZON_URL);
  const acct = await hz.loadAccount(address).catch(() => null);
  if (!acct) throw new EarnError("Get test XLM first, so your account exists on Testnet.", 409);
  if (!acct.balances.some((b) => "asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === EARN.usdcIssuer)) throw new EarnError("Add USDC to your account first.", 409);
  const op = Keypair.fromSecret(secret);
  const src = await hz.loadAccount(op.publicKey());
  const tx = new TransactionBuilder(src, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
    .addOperation(Operation.payment({ destination: address, asset: new Asset("USDC", EARN.usdcIssuer), amount: FAUCET_AMOUNT }))
    .setTimeout(60).build();
  tx.sign(op);
  try {
    const r = await hz.submitTransaction(tx);
    d.prepare("INSERT OR REPLACE INTO earn_faucet (address, last_at) VALUES (?, ?)").run(address, Date.now());
    ipHits.set(ip, [...hits, Date.now()]);
    return { hash: r.hash, amount: (BigInt(FAUCET_AMOUNT) * 10_000_000n).toString() };
  } catch {
    throw new EarnError("The faucet is busy. Try again in a minute.", 502);
  }
}

export { MIN_DEPOSIT };
