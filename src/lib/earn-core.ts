/**
 * Coffer Earn: shared types and the signed-message format (browser, server and scripts). No path aliases, so Node
 * scripts can import this file directly.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { sep53Payload } from "stellar-confidential-token-sdk";
import type { Sealed } from "./swap-core";

export type EarnVenue = "blend" | "defindex";
export type EarnKind = "deposit" | "redeem";
export type EarnStatus = "submitted" | "batched" | "unwrapped" | "out_of_vault" | "in_vault" | "done" | "rejected";
export type EarnStep = { s: EarnStatus; at: number; tx?: string };
export type EarnRequest = {
  id: string; venue: EarnVenue; kind: EarnKind; user: string; txHash: string; seal: Sealed | null; payoutSeal: Sealed | null; payoutTx: string | null;
  batchId: string | null; status: EarnStatus; steps: EarnStep[]; note: string | null; createdAt: number; updatedAt: number;
};
export type EarnBatch = { id: string; venue: EarnVenue; kind: EarnKind; total: string; status: string; createdAt: number; updatedAt: number };
export type EarnHistoryPoint = { ts: number; tvlUsd: number };
export type EarnVenueStats = {
  id: EarnVenue;
  name: string;
  subtitle: string;
  logo: string;
  url: string;
  contract: string;
  contractUrl: string;
  protocolTvlUsd: number | null;
  testnetTvlXlm: number | null;
  testnetTvlUsd: number | null;
  sharePriceXlm: number | null;
  supplyApr: number | null;
  utilization: number | null;
  xlmPriceUsd: number | null;
  history: EarnHistoryPoint[];
  updatedAt: number;
};
export type EarnResponse = {
  venues: Record<EarnVenue, EarnVenueStats>;
  requests: EarnRequest[];
  batches: EarnBatch[];
};

/** Progress shown for each request: native Stellar deposits and withdrawals each have three steps. */
export const EARN_STEPS: Record<EarnKind, { s: EarnStatus; label: string }[]> = {
  deposit: [{ s: "batched", label: "Batched" }, { s: "unwrapped", label: "Unwrapped" }, { s: "in_vault", label: "In vault" }],
  redeem: [{ s: "batched", label: "Batched" }, { s: "out_of_vault", label: "Out of vault" }, { s: "done", label: "Back in wallet" }],
};

export const MIN_DEPOSIT = 10_000_000n; // 1 XLM

export const isEarnVenue = (v: unknown): v is EarnVenue => v === "blend" || v === "defindex";

export const earnMessage = (kind: EarnKind, txHash: string, ts: number, venue: EarnVenue = "blend") =>
  `Coffer Earn ${venue} ${kind}\ntx: ${txHash}\nts: ${ts}`;
export const earnMessagePayload = (kind: EarnKind, txHash: string, ts: number, venue: EarnVenue = "blend") =>
  sep53Payload(new TextEncoder().encode(earnMessage(kind, txHash, ts, venue)));
export function verifyEarnMessage(addr: string, kind: EarnKind, txHash: string, ts: number, sigHex: string, venue: EarnVenue = "blend"): boolean {
  try {
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 15 * 60_000) return false;
    return Keypair.fromPublicKey(addr).verify(Buffer.from(earnMessagePayload(kind, txHash, ts, venue)), Buffer.from(sigHex, "hex"));
  } catch {
    return false;
  }
}
