import { Asset, BASE_FEE, Horizon, Keypair, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { BORROW, NETWORK, isG } from "@/lib/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AMOUNT = 1_000n;
const COOLDOWN_MS = 60 * 60_000;
const lastClaim = new Map<string, number>();

/**
 * Pays 1,000 Blend Testnet USDC (the USDC of Blend's official Testnet v2.1 pool) from Coffer's operator float.
 * Blend's own faucet skips USDC for accounts that already claimed it, so judges testing Blend Borrow can get it here.
 * The account needs a Blend Testnet USDC trustline first.
 */
export async function POST(req: Request) {
  const { address } = (await req.json().catch(() => ({}))) as { address?: string };
  if (!address || !isG(address)) return Response.json({ error: "Enter a Stellar account that starts with G" }, { status: 400 });
  const secret = process.env.COFFER_OPERATOR_SECRET;
  if (!secret) return Response.json({ error: "The Blend USDC faucet isn't configured on this server." }, { status: 503 });
  const prev = lastClaim.get(address) ?? 0;
  if (Date.now() - prev < COOLDOWN_MS) return Response.json({ error: "This account already claimed Blend Testnet USDC in the last hour." }, { status: 429 });

  const hz = new Horizon.Server(process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org");
  const acct = await hz.loadAccount(address).catch(() => null);
  if (!acct) return Response.json({ error: "Get test XLM first, so your account exists on Testnet." }, { status: 409 });
  if (!acct.balances.some((b) => "asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === BORROW.blendUsdcIssuer)) {
    return Response.json({ error: "Add the Blend Testnet USDC trustline first, then try again.", needsTrustline: true }, { status: 409 });
  }
  try {
    const op = Keypair.fromSecret(secret);
    const source = await hz.loadAccount(op.publicKey());
    const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
      .addOperation(Operation.payment({ destination: address, asset: new Asset("USDC", BORROW.blendUsdcIssuer), amount: AMOUNT.toString() }))
      .setTimeout(120)
      .build();
    tx.sign(op);
    const res = await hz.submitTransaction(tx);
    lastClaim.set(address, Date.now());
    return Response.json({ ok: true, hash: res.hash, amount: (AMOUNT * 10_000_000n).toString(), token: "USDC" });
  } catch {
    return Response.json({ error: "The Blend USDC faucet is busy. Try again in a minute." }, { status: 502 });
  }
}
