import { Address, Asset, BASE_FEE, Contract, Keypair, Operation, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import { DEFAULT_TOKENS, NETWORK, isG } from "@/lib/config";
import { FRIENDBOT_URL } from "@/lib/server/env";
import { horizonAccount, server } from "@/lib/server/chain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MINT: Record<string, bigint> = { USDC: 10_000n, EURC: 10_000n, WBTC: 1n, USDT: 10_000n };

/**
 * Test tokens: Friendbot XLM (default); Tidepool's Testnet USDC / USDT paid from Coffer's operator float (the account needs a
 * trustline first); or Coffer's test EURC / WBTC minted by the operator.
 */
export async function POST(req: Request) {
  const { address, token } = (await req.json().catch(() => ({}))) as { address?: string; token?: string };
  if (!address || !isG(address)) return Response.json({ error: "Enter a Stellar account that starts with G" }, { status: 400 });
  if (token && token !== "XLM") return mint(address, token);
  const r = await fetch(`${FRIENDBOT_URL}/?addr=${encodeURIComponent(address)}`, { cache: "no-store" });
  if (r.ok) {
    const j = (await r.json().catch(() => ({}))) as { hash?: string; id?: string };
    return Response.json({ ok: true, hash: j.hash ?? j.id ?? null });
  }
  const text = await r.text();
  if (/already funded|createAccountAlreadyExist|op_already_exists/i.test(text)) {
    return Response.json({ error: "This account already has test XLM. Friendbot only funds new accounts." }, { status: 409 });
  }
  return Response.json({ error: "Friendbot is busy. Try again in a minute." }, { status: 502 });
}

async function mint(address: string, code: string) {
  const t = DEFAULT_TOKENS.find((x) => x.underlyingSymbol === code && code in MINT);
  if (!t) return Response.json({ error: "Unknown token" }, { status: 400 });
  const secret = process.env.COFFER_OPERATOR_SECRET;
  if (!secret) return Response.json({ error: "The test token faucet isn't configured on this server." }, { status: 503 });
  try {
    await server.getAccount(address);
  } catch {
    return Response.json({ error: "Get test XLM first, so your account exists on Testnet." }, { status: 409 });
  }
  const op = Keypair.fromSecret(secret);
  const amount = MINT[code]! * 10_000_000n;
  if (t.issuer) {
    const a = await horizonAccount(address).catch(() => null);
    if (!a?.balances.some((b) => b.code === code && b.issuer === t.issuer)) {
      return Response.json({ error: `Add ${code} to your account first (a Stellar trustline), then try again.`, needsTrustline: true }, { status: 409 });
    }
  }
  try {
    const acct = await server.getAccount(op.publicKey());
    const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
      .addOperation(
        t.issuer
          ? Operation.payment({ destination: address, asset: new Asset(code, t.issuer), amount: MINT[code]!.toString() })
          : new Contract(t.underlying).call("mint", new Address(address).toScVal(), nativeToScVal(amount, { type: "i128" })),
      )
      .setTimeout(120)
      .build();
    const prepared = t.issuer ? tx : await server.prepareTransaction(tx);
    prepared.sign(op);
    const s = await server.sendTransaction(prepared);
    if (s.status === "ERROR") throw new Error("rejected");
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const res = await server.getTransaction(s.hash);
      if (res.status === "SUCCESS") return Response.json({ ok: true, hash: s.hash, amount: amount.toString(), token: code });
      if (res.status === "FAILED") throw new Error("failed");
    }
    return Response.json({ ok: true, hash: s.hash, amount: amount.toString(), token: code, pending: true });
  } catch {
    return Response.json({ error: `The ${code} faucet is busy. Try again in a minute.` }, { status: 502 });
  }
}
