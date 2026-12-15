"use client";

/**
 * Confidential RFQ swap, browser side. Amounts are sealed and opened here; payment proofs are made here; Coffer's
 * server only relays sealed data and signed payloads. See src/lib/swap-core.ts for the privacy model.
 */
import { Address, BASE_FEE, Operation, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { CONTRACTS, NETWORK, OPERATOR } from "@/lib/config";
import {
  MAX_QUOTE_MS, attachSignature, authPreimage, ledgersFor, newQuoteId, openIntent, openLeg, openSealed, sealAmount, sealIntent, settleArgs, swapMessage,
  swapMessagePayload, type IntentSeals, type Swap,
} from "@/lib/swap-core";
import { chainClient, type CofferWallet } from "./engine";
import type { CofferSigner } from "./signers";

export type SwapsResponse = { swapContract: string; makers: string[]; isMaker: boolean; asTaker: Swap[]; asMaker: Swap[] };

const hexOf = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");

async function signed(signer: CofferSigner, action: string, id: string) {
  const ts = Date.now();
  const sig = await signer.signMessage(swapMessage(action, id, ts), swapMessagePayload(action, id, ts));
  return { ts, sig: hexOf(sig) };
}

async function call(url: string, body: unknown): Promise<Swap> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await r.json()) as Swap & { error?: string };
  if (!r.ok) throw new Error(j.error ?? "Request failed");
  return j;
}

async function viewingKeyOf(token: string, address: string) {
  const acct = await chainClient(token).confidentialBalance(address);
  return acct?.viewingPublicKey ?? null;
}

/** Makers that set up a private balance on `token`, so they can read a request and receive that token. */
export async function readyMakers(token: string, makers: string[]): Promise<string[]> {
  const out = await Promise.all(makers.map(async (m) => ((await viewingKeyOf(token, m)) ? m : null)));
  return out.filter((m): m is string => !!m);
}

/** Post a request: seal the amounts to each maker's viewing key and to your own, sign, send. */
export async function postIntent(signer: CofferSigner, sell: CofferWallet, tokenB: string, amount: bigint, min: bigint, expiresAt: number, makers: string[]): Promise<Swap> {
  const id = crypto.randomUUID();
  const seals: IntentSeals = { taker: sealIntent(sell.account.keys.PVK, amount, min), makers: {} };
  for (const m of makers) {
    const pvk = await viewingKeyOf(sell.token.contract, m);
    if (pvk) seals.makers[m] = sealIntent(pvk, amount, min);
  }
  if (!Object.keys(seals.makers).length) throw new Error("No market maker is ready for this token yet.");
  const { ts, sig } = await signed(signer, "post", id);
  return call("/api/swaps", { id, taker: signer.publicKey, tokenA: sell.token.contract, tokenB, seals, expiresAt, ts, sig });
}

/** Your own request amounts (taker), or the maker's copy. */
export function readIntent(s: Swap, me: string, sellWallet: CofferWallet | undefined) {
  if (!sellWallet) return null;
  return openIntent(sellWallet.account.keys.vk, s.taker === me ? s.seals.taker : s.seals.makers[me]);
}

/** The quoted amount: the taker reads his sealed copy, the maker reads his. */
export function readQuote(s: Swap, me: string, buyWalletOrMakerWallet: CofferWallet | undefined): bigint | null {
  if (!buyWalletOrMakerWallet || !s.quoteSeals) return null;
  return openSealed(buyWalletOrMakerWallet.account.keys.vk, s.taker === me ? s.quoteSeals.taker : s.quoteSeals.maker);
}

/** Maker: build your payment proof to the taker (in the browser), seal the amount, sign and send the quote. */
export async function quoteIntent(signer: CofferSigner, payWallet: CofferWallet, s: Swap, amountB: bigint, validMs: number): Promise<Swap> {
  const takerPvk = await viewingKeyOf(s.tokenB, s.taker);
  if (!takerPvk) throw new Error("The requester hasn't set up a private balance for this token yet.");
  const ms = Math.min(validMs, MAX_QUOTE_MS);
  const built = await payWallet.account.build({ kind: "send", to: s.taker, amount: amountB });
  const latest = (await payWallet.client.server.getLatestLedger()).sequence;
  const { ts, sig } = await signed(signer, "quote", s.id);
  return call(`/api/swaps/${s.id}`, {
    action: "quote", maker: signer.publicKey, quoteId: newQuoteId(), dataB: built.args[2]!.toXDR("base64"),
    quoteSeals: { taker: sealAmount(takerPvk, amountB), maker: sealAmount(payWallet.account.keys.PVK, amountB) },
    expiryLedger: latest + ledgersFor(ms), quoteExpiresAt: Date.now() + ms, ts, sig,
  });
}

export async function declineIntent(signer: CofferSigner, s: Swap): Promise<Swap> {
  const { ts, sig } = await signed(signer, "decline", s.id);
  return call(`/api/swaps/${s.id}`, { action: "decline", maker: signer.publicKey, ts, sig });
}

export async function cancelIntent(signer: CofferSigner, s: Swap): Promise<Swap> {
  const { ts, sig } = await signed(signer, "cancel", s.id);
  return call(`/api/swaps/${s.id}`, { action: "cancel", taker: signer.publicKey, ts, sig });
}

async function simulate(server: rpc.Server, source: string, args: xdr.ScVal[], auth?: xdr.SorobanAuthorizationEntry[]) {
  const acct = await server.getAccount(source);
  const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
    .addOperation(auth ? Operation.invokeContractFunction({ contract: CONTRACTS.swap, function: "settle", args, auth }) : Operation.invokeContractFunction({ contract: CONTRACTS.swap, function: "settle", args }))
    .setTimeout(180)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return { tx, sim };
}
const authOf = (e: xdr.SorobanAuthorizationEntry) => (e.credentials().switch().name === "sorobanCredentialsAddress" ? Address.fromScAddress(e.credentials().address().address()).toString() : "source");

/**
 * Taker: open the maker's payment (you are its recipient) and check it covers your minimum, build your own payment
 * proof, then sign your side. Your signature only works together with that exact maker payment.
 */
export async function acceptQuote(signer: CofferSigner, sell: CofferWallet, buy: CofferWallet, s: Swap): Promise<Swap> {
  if (!s.dataB || !s.quoteId || !s.maker || !s.quoteExpiryLedger) throw new Error("There's no quote to accept.");
  const mine = openIntent(sell.account.keys.vk, s.seals.taker);
  if (!mine) throw new Error("Couldn't read your request with this wallet.");
  const gets = openLeg(buy.account.keys.vk, s.dataB);
  if (gets === null) throw new Error("The maker's payment couldn't be checked, so it wasn't accepted.");
  if (gets < mine.min) throw new Error("The maker's payment is below your minimum.");
  const built = await sell.account.build({ kind: "send", to: s.maker, amount: mine.amount });
  const dataA = built.args[2]!.toXDR("base64");
  const args = settleArgs({ quoteId: s.quoteId, expiryLedger: s.quoteExpiryLedger, taker: s.taker, tokenA: s.tokenA, dataA, maker: s.maker, tokenB: s.tokenB, dataB: s.dataB });
  const { sim } = await simulate(sell.client.server, OPERATOR, args);
  const entry = (sim.result?.auth ?? []).find((e) => authOf(e) === s.taker);
  if (!entry) throw new Error("Couldn't prepare your signature.");
  const { preimage, payload } = authPreimage(entry, NETWORK.passphrase, s.quoteExpiryLedger);
  const sig = await signer.signAuthEntry(preimage, payload);
  const takerAuth = attachSignature(entry, s.taker, s.quoteExpiryLedger, sig).toXDR("base64");
  return call(`/api/swaps/${s.id}`, { action: "accept", taker: s.taker, dataA, takerAuth });
}

/** Maker: open the taker's payment (you are its recipient), check the amount, then sign and submit the settlement. */
export async function settleSwap(signer: CofferSigner, receive: CofferWallet, s: Swap): Promise<Swap> {
  if (!s.dataA || !s.takerAuth || !s.dataB || !s.quoteId || !s.quoteExpiryLedger) throw new Error("This swap isn't ready to settle.");
  const intent = openIntent(receive.account.keys.vk, s.seals.makers[signer.publicKey]);
  const gets = openLeg(receive.account.keys.vk, s.dataA);
  if (!intent || gets === null || gets < intent.amount) throw new Error("The requester's payment doesn't match the request, so it wasn't settled.");
  const args = settleArgs({ quoteId: s.quoteId, expiryLedger: s.quoteExpiryLedger, taker: s.taker, tokenA: s.tokenA, dataA: s.dataA, maker: signer.publicKey, tokenB: s.tokenB, dataB: s.dataB });
  const server = receive.client.server;
  const first = await simulate(server, signer.publicKey, args);
  const taker = xdr.SorobanAuthorizationEntry.fromXDR(s.takerAuth, "base64");
  const auth = (first.sim.result?.auth ?? []).map((e) => (authOf(e) === s.taker ? taker : e));
  const { tx, sim } = await simulate(server, signer.publicKey, args, auth);
  const ready = rpc.assembleTransaction(tx, sim).build();
  const signedXdr = await signer.sign(ready.toXDR());
  return call(`/api/swaps/${s.id}`, { action: "settle", maker: signer.publicKey, xdr: signedXdr });
}
