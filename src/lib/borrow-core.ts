/**
 * Coffer Borrow: shared types, exact LTV / Health Factor / Liquidation Price math,
 * and SEP-53 signed-message format (browser, server, and worker scripts). No path aliases.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { sep53Payload } from "stellar-confidential-token-sdk";
import type { Sealed } from "./swap-core";

export type BorrowVenue = "blend" | "xoxno";
export type BorrowAsset = "XLM" | "USDC";
export type LoanStatus = "pending" | "active" | "repaying" | "closed" | "rejected";
// XOXNO requires at least $5 of LTV-weighted collateral. Its oracle values XLM far below Coffer's display price,
// so use conservative fixed minimums (75 XLM settled successfully; 20 and 60 XLM did not).
export const XOXNO_MIN_COLLATERAL: Record<BorrowAsset, number> = { XLM: 75, USDC: 6 };
export function xoxnoMinimumError(venue: string, collateralAsset: BorrowAsset, collateralStroops: bigint): string | null {
  if (venue !== "xoxno") return null;
  const min = XOXNO_MIN_COLLATERAL[collateralAsset];
  if (collateralStroops >= BigInt(min) * 10_000_000n) return null;
  return `XOXNO Lending requires at least ${min} ${collateralAsset} as collateral ($5 after adjusting for XOXNO's price and LTV).`;
}

export type LoanEventKind = "open" | "topup" | "repay";

export type LoanEvent = {
  id: string;
  loanId: string;
  kind: LoanEventKind;
  txHash: string;
  amount: string;
  seal: Sealed | null;
  status: "submitted" | "batched" | "settled" | "rejected";
  settleTx: string | null;
  note: string | null;
  createdAt: number;
  updatedAt: number;
};

export type BorrowReserveMetrics = {
  asset: BorrowAsset;
  symbol: string;
  contract: string;
  priceUsd: number;
  supplied: number;
  borrowed: number;
  availableLiquidity: number;
  utilizationPct: number;
  supplyAprPct: number;
  borrowAprPct: number;
  maxLtvPct: number;
  liquidationThresholdPct: number;
  cFactor: number;
  lFactor: number;
};

export type BorrowHistoryPoint = { ts: number; tvlUsd: number };

export type BorrowVenueStats = {
  id: BorrowVenue;
  name: string;
  subtitle: string;
  logo: string;
  url: string;
  contract: string;
  contractUrl: string;
  protocolTvlUsd: number | null;
  testnetSuppliedUsd: number | null;
  testnetBorrowedUsd: number | null;
  reserves: Record<BorrowAsset, BorrowReserveMetrics>;
  history: BorrowHistoryPoint[];
  updatedAt: number;
};

export type BorrowLoan = {
  id: string;
  venue: BorrowVenue;
  /** Blend loan opened before the switch to Blend Testnet v2.1: stays on Blend V2b and uses Circle Testnet USDC. */
  legacyBlend?: boolean;
  user: string;
  collateralAsset: BorrowAsset;
  debtAsset: BorrowAsset;
  collateralAmount: string;
  debtAmount: string;
  collateralSeal: Sealed | null;
  debtSeal: Sealed | null;
  payoutSeal: Sealed | null;
  collateralUsd: number;
  debtUsd: number;
  ltvPct: number;
  maxLtvPct: number;
  safeMaxLtvPct: number;
  liquidationThresholdPct: number;
  healthFactor: number;
  liquidationPriceUsd: number | null;
  liquidationDirection: "above" | "below" | null;
  borrowAprPct: number;
  status: LoanStatus;
  openTx: string;
  settleTx: string | null;
  payoutTx: string | null;
  note: string | null;
  events: LoanEvent[];
  createdAt: number;
  updatedAt: number;
};

export type BorrowResponse = {
  venues: Record<BorrowVenue, BorrowVenueStats>;
  loans: BorrowLoan[];
  prices: { XLM: number; USDC: number };
  updatedAt: number;
};

export const isBorrowVenue = (v: unknown): v is BorrowVenue => v === "blend" || v === "xoxno";
export const isBorrowAsset = (v: unknown): v is BorrowAsset => v === "XLM" || v === "USDC";

/** Maximum safe opening LTV (85% of the venue's liquidation/max LTV, capped at 82%) so loans start healthy. */
export function safeMaxLtvFor(venue: BorrowVenue, colReserve: BorrowReserveMetrics, debtReserve: BorrowReserveMetrics): number {
  const venueMax =
    venue === "blend"
      ? colReserve.cFactor * debtReserve.lFactor * 100
      : colReserve.maxLtvPct;
  return Math.min(82, Math.floor(venueMax * 0.85 * 10) / 10);
}

/**
 * Exact collateralized loan risk metrics for both Blend Testnet v2.1 and XOXNO Lending Testnet:
 * - Blend: HF = (col * pCol * c_factor) / (debt * pDebt / l_factor)
 * - XOXNO: HF = (col * pCol * liqThreshold) / (debt * pDebt)
 * Liquidation price is always expressed in USD per 1 XLM:
 * - USDC collateral / XLM debt -> loan liquidates if XLM rises ABOVE liquidationPriceUsd
 * - XLM collateral / USDC debt -> loan liquidates if XLM falls BELOW liquidationPriceUsd
 */
export function computeLoanMetrics(args: {
  venue: BorrowVenue;
  collateralAsset: BorrowAsset;
  debtAsset: BorrowAsset;
  collateralAmount: number;
  debtAmount: number;
  xlmPriceUsd: number;
  usdcPriceUsd: number;
  colReserve: BorrowReserveMetrics;
  debtReserve: BorrowReserveMetrics;
}) {
  const { venue, collateralAsset, debtAsset, collateralAmount, debtAmount, xlmPriceUsd, usdcPriceUsd, colReserve, debtReserve } = args;
  const pCol = collateralAsset === "XLM" ? xlmPriceUsd : usdcPriceUsd;
  const pDebt = debtAsset === "XLM" ? xlmPriceUsd : usdcPriceUsd;
  const collateralUsd = Math.max(0, collateralAmount * pCol);
  const debtUsd = Math.max(0, debtAmount * pDebt);
  const ltvPct = collateralUsd > 0 ? (debtUsd / collateralUsd) * 100 : 0;

  const effectiveLiqFactor =
    venue === "blend"
      ? colReserve.cFactor * debtReserve.lFactor
      : colReserve.liquidationThresholdPct / 100;
  const liquidationThresholdPct = effectiveLiqFactor * 100;
  const maxLtvPct = venue === "blend" ? liquidationThresholdPct : colReserve.maxLtvPct;
  const safeMaxLtvPct = safeMaxLtvFor(venue, colReserve, debtReserve);

  const healthFactor = debtUsd > 0 ? (collateralUsd * effectiveLiqFactor) / debtUsd : 999;

  let liquidationPriceUsd: number | null = null;
  let liquidationDirection: "above" | "below" | null = null;
  if (collateralAmount > 0 && debtAmount > 0 && effectiveLiqFactor > 0) {
    if (collateralAsset === "USDC" && debtAsset === "XLM") {
      // HF = (colUsdc * usdcPrice * effLiq) / (debtXlm * P_xlm) = 1
      liquidationPriceUsd = (collateralAmount * usdcPriceUsd * effectiveLiqFactor) / debtAmount;
      liquidationDirection = "above";
    } else if (collateralAsset === "XLM" && debtAsset === "USDC") {
      // HF = (colXlm * P_xlm * effLiq) / (debtUsdc * usdcPrice) = 1
      liquidationPriceUsd = (debtAmount * usdcPriceUsd) / (collateralAmount * effectiveLiqFactor);
      liquidationDirection = "below";
    }
  }

  return {
    collateralUsd,
    debtUsd,
    ltvPct,
    maxLtvPct,
    safeMaxLtvPct,
    liquidationThresholdPct,
    healthFactor,
    liquidationPriceUsd,
    liquidationDirection,
  };
}

export const borrowMessage = (action: LoanEventKind, venue: BorrowVenue, txHash: string, ts: number, loanId = "") =>
  `Coffer Borrow ${venue} ${action}\nloan: ${loanId}\ntx: ${txHash}\nts: ${ts}`;

export const borrowMessagePayload = (action: LoanEventKind, venue: BorrowVenue, txHash: string, ts: number, loanId = "") =>
  sep53Payload(new TextEncoder().encode(borrowMessage(action, venue, txHash, ts, loanId)));

export function verifyBorrowMessage(
  addr: string,
  action: LoanEventKind,
  venue: BorrowVenue,
  txHash: string,
  ts: number,
  sigHex: string,
  loanId = "",
): boolean {
  try {
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 15 * 60_000) return false;
    return Keypair.fromPublicKey(addr).verify(
      Buffer.from(borrowMessagePayload(action, venue, txHash, ts, loanId)),
      Buffer.from(sigHex, "hex"),
    );
  } catch {
    return false;
  }
}
