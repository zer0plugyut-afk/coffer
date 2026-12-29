import { Asset, BASE_FEE, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { BORROW, NETWORK, isG } from "@/lib/config";
import { db } from "@/lib/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AMOUNT = 25n;
const COOLDOWN_MS = 24 * 60 * 60_000;

/**
 * Pays 25 Blend Testnet USDC (the USDC of Blend's official Testnet v2.1 pool) from Coffer's operator float, once per 24 hours per account.
 * Blend's own faucet skips USDC for accounts that already claimed it, so judges testing Blend Borrow can get it here.
 * The account needs a Blend Testnet USDC trustline first.
 */
export async function POST(req: Request) {
  const { address } = (await req.json().catch(() => ({}))) as { address?: string };
  if (!address || !isG(address)) return Response.json({ error: "Enter a Stellar account that starts with G" }, { status: 400 });
  const secret = process.env.COFFER_OPERATOR_SECRET;
  if (!secret) return Response.json({ error: "The Blend USDC faucet isn't configured on this server." }, { status: 503 });
  const d = db();
  const key = "borrow_blend_faucet_" + address;
  const limitError = () => Response.json({ error: "This account already claimed Blend Testnet USDC in the last 24 hours." }, { status: 429 });
  const row = d.prepare("SELECT v FROM meta WHERE k = ?").get(key) as { v: string } | undefined;
  if (row && Date.now() - Number(row.v) < COOLDOWN_MS) return limitError();

  const hz = new Horizon.Server(process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org");
  const acct = await hz.loadAccount(address).catch(() => null);
  if (!acct) return Response.json({ error: "Get test XLM first, so your account exists on Testnet." }, { status: 409 });
  if (!acct.balances.some((b) => "asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === BORROW.blendUsdcIssuer)) {
    return Response.json({ error: "Add the Blend Testnet USDC trustline first, then try again.", needsTrustline: true }, { status: 409 });
  }
  // Reserve the claim atomically in SQLite so concurrent requests and redeploys respect the limit.
  const now = Date.now();
  const reserved = d.prepare(
    "INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v WHERE CAST(meta.v AS INTEGER) <= ?",
  ).run(key, String(now), now - COOLDOWN_MS);
  if (Number(reserved.changes) === 0) return limitError();
  try {
    const op = Keypair.fromSecret(secret);
    const source = await hz.loadAccount(op.publicKey());
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
      .addOperation(Operation.payment({ destination: address, asset: new Asset("USDC", BORROW.blendUsdcIssuer), amount: AMOUNT.toString() }))
      .setTimeout(120)
      .build();
    tx.sign(op);
    const res = await hz.submitTransaction(tx);
    return Response.json({ ok: true, hash: res.hash, amount: (AMOUNT * 10_000_000n).toString(), token: "USDC" });
  } catch {
    d.prepare("DELETE FROM meta WHERE k = ?").run(key);
    return Response.json({ error: "The Blend USDC faucet is busy. Try again in a minute." }, { status: 502 });
  }
}
