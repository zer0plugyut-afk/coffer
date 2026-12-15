/**
 * Coffer Earn: shared types and the signed-message format (browser, server and scripts). No path aliases, so Node
 * scripts can import this file directly.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { sep53Payload } from "stellar-confidential-token-sdk";
import type { Sealed } from "./swap-core";

export type EarnKind = "deposit" | "redeem";
export type EarnStatus = "submitted" | "batched" | "unwrapped" | "out_of_vault" | "bridging" | "in_vault" | "done" | "rejected";
export type EarnStep = { s: EarnStatus; at: number; tx?: string; chain?: "sepolia" };
export type EarnRequest = {
  id: string; kind: EarnKind; user: string; txHash: string; seal: Sealed | null; payoutSeal: Sealed | null; payoutTx: string | null;
  batchId: string | null; status: EarnStatus; steps: EarnStep[]; note: string | null; createdAt: number; updatedAt: number;
};
export type EarnBatch = { id: string; kind: EarnKind; total: string; status: string; createdAt: number; updatedAt: number };
export type EarnStats = { ts: number; totalAssets: number; sharePrice: number; supplyApy: number; borrowApy: number; utilization: number };
export type EarnResponse = { stats: EarnStats | null; history: EarnStats[]; requests: EarnRequest[]; batches: EarnBatch[] };

/** Progress shown for each request: deposits and withdrawals each have four steps. */
export const EARN_STEPS: Record<EarnKind, { s: EarnStatus; label: string }[]> = {
  deposit: [{ s: "batched", label: "Batched" }, { s: "unwrapped", label: "Unwrapped" }, { s: "bridging", label: "Bridging" }, { s: "in_vault", label: "In vault" }],
  redeem: [{ s: "batched", label: "Batched" }, { s: "out_of_vault", label: "Out of vault" }, { s: "bridging", label: "Bridging" }, { s: "done", label: "Back in wallet" }],
};

/** 1 cEARN = 1 vault share (the vault's shares have 18 decimals, cEARN has 7). */
export const MIN_DEPOSIT = 10_000_000n; // 1 USDC

export const earnMessage = (kind: EarnKind, txHash: string, ts: number) => `Coffer Earn ${kind}\ntx: ${txHash}\nts: ${ts}`;
export const earnMessagePayload = (kind: EarnKind, txHash: string, ts: number) => sep53Payload(new TextEncoder().encode(earnMessage(kind, txHash, ts)));
export function verifyEarnMessage(addr: string, kind: EarnKind, txHash: string, ts: number, sigHex: string): boolean {
  try {
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 15 * 60_000) return false;
    return Keypair.fromPublicKey(addr).verify(Buffer.from(earnMessagePayload(kind, txHash, ts)), Buffer.from(sigHex, "hex"));
  } catch {
    return false;
  }
}
