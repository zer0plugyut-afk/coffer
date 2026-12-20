"use client";

/**
 * Coffer Earn, browser side. Deposits and withdrawals are private sends to the Earn batcher, made and proven here.
 * Each request carries a copy of its amount locked to your own viewing key, so only you can read it in the app.
 */
import { Asset, BASE_FEE, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { EARN, NETWORK } from "@/lib/config";
import { earnMessage, earnMessagePayload, type EarnKind, type EarnRequest, type EarnResponse, type EarnVenue } from "@/lib/earn-core";
import { openSealed, sealAmount, type Sealed } from "@/lib/swap-core";
import { chainClient, type CofferWallet } from "./engine";
import type { CofferSigner } from "./signers";

const hexOf = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");

export async function fetchEarn(address: string | null): Promise<EarnResponse> {
  const r = await fetch(`/api/earn${address ? `?address=${address}` : ""}`, { cache: "no-store" });
  if (!r.ok) throw new Error("Couldn't load Earn");
  return (await r.json()) as EarnResponse;
}

/** Add a classic Stellar Testnet asset (USDC or USDT) to the account (a Stellar trustline), so it can hold it. */
export async function addTrustline(signer: CofferSigner, code: string, issuer: string): Promise<string> {
  const source = await chainClient().server.getAccount(signer.publicKey);
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
    .addOperation(Operation.changeTrust({ asset: new Asset(code, issuer) })).setTimeout(120).build();
  const signed = await signer.sign(tx.toXDR());
  const r = await fetch("/api/tx/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ xdr: signed }) });
  const j = (await r.json()) as { hash?: string; error?: string };
  if (!r.ok || !j.hash) throw new Error(j.error ?? `Adding ${code} didn't go through`);
  return j.hash;
}
export const addUsdcTrustline = (signer: CofferSigner) => addTrustline(signer, "USDC", EARN.usdcIssuer);

export async function claimEarnFaucet(address: string): Promise<string> {
  const r = await fetch("/api/earn/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address }) });
  const j = (await r.json()) as { hash?: string; error?: string };
  if (!r.ok || !j.hash) throw new Error(j.error ?? "The faucet didn't answer");
  return j.hash;
}

/** Deposit (private cXLM) or withdraw (private cEARN shares) for Blend or DeFindex. */
export async function submitEarn(
  signer: CofferSigner,
  wallet: CofferWallet,
  kind: EarnKind,
  amount: bigint,
  venue: EarnVenue,
  onPhase?: (p: string) => void,
): Promise<EarnRequest> {
  onPhase?.("Making the private payment…");
  const txHash = await wallet.sendPrivately(EARN.batcher, amount);
  onPhase?.("Signing the request…");
  const ts = Date.now();
  const sig = hexOf(await signer.signMessage(earnMessage(kind, txHash, ts, venue), earnMessagePayload(kind, txHash, ts, venue)));
  const r = await fetch("/api/earn", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ venue, kind, user: signer.publicKey, txHash, seal: sealAmount(wallet.account.keys.PVK, amount), ts, sig }),
  });
  const j = (await r.json()) as EarnRequest & { error?: string };
  if (!r.ok) throw new Error(j.error ?? "Earn didn't accept the request");
  return j;
}

/** Open an amount locked to this wallet's viewing key (null when locked or not yours). */
export function openAmount(wallet: CofferWallet | undefined, s: Sealed | null): bigint | null {
  if (!wallet || !s) return null;
  return openSealed(wallet.account.keys.vk, s);
}
