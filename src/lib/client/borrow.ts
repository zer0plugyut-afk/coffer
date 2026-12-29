"use client";

import { BORROW } from "@/lib/config";
import {
  borrowMessage, borrowMessagePayload, xoxnoMinimumError,
  type BorrowAsset, type BorrowLoan, type BorrowResponse, type BorrowVenue,
} from "@/lib/borrow-core";
import { sealAmount } from "@/lib/swap-core";
import { addTrustline } from "./earn";
import type { CofferWallet } from "./engine";
import type { CofferSigner } from "./signers";

const hexOf = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export async function fetchBorrow(address: string | null): Promise<BorrowResponse> {
  const url = address ? `/api/borrow?address=${encodeURIComponent(address)}` : "/api/borrow";
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error("Borrow markets didn't answer");
  return (await r.json()) as BorrowResponse;
}

export const addCircleUsdcTrustline = (signer: CofferSigner) => addTrustline(signer, "USDC", BORROW.circleUsdcIssuer);

export async function openBorrowLoan(args: {
  signer: CofferSigner;
  collateralWallet: CofferWallet;
  debtWallet: CofferWallet;
  venue: BorrowVenue;
  collateralAsset: BorrowAsset;
  debtAsset: BorrowAsset;
  collateralAmount: bigint;
  debtAmount: bigint;
  onPhase?: (p: string) => void;
}): Promise<BorrowLoan> {
  const { signer, collateralWallet, debtWallet, venue, collateralAsset, debtAsset, collateralAmount, debtAmount, onPhase } = args;
  const minimumError = xoxnoMinimumError(venue, collateralAsset, collateralAmount);
  if (minimumError) throw new Error(minimumError);
  onPhase?.("Sending encrypted collateral…");
  const txHash = await collateralWallet.sendPrivately(BORROW.batcher, collateralAmount);
  onPhase?.("Signing your borrow request…");
  const ts = Date.now();
  const sig = hexOf(await signer.signMessage(borrowMessage("open", venue, txHash, ts, ""), borrowMessagePayload("open", venue, txHash, ts, "")));
  const r = await fetch("/api/borrow/open", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      venue,
      user: signer.publicKey,
      collateralAsset,
      debtAsset,
      collateralAmount: collateralAmount.toString(),
      debtAmount: debtAmount.toString(),
      txHash,
      collateralSeal: sealAmount(collateralWallet.account.keys.PVK, collateralAmount),
      debtSeal: sealAmount(debtWallet.account.keys.PVK, debtAmount),
      ts,
      sig,
    }),
  });
  const j = (await r.json()) as BorrowLoan & { error?: string };
  if (!r.ok) throw new Error(j.error ?? "Couldn't open the loan");
  return j;
}

export async function topUpBorrowLoan(args: {
  signer: CofferSigner;
  collateralWallet: CofferWallet;
  loan: BorrowLoan;
  addAmount: bigint;
  onPhase?: (p: string) => void;
}): Promise<BorrowLoan> {
  const { signer, collateralWallet, loan, addAmount, onPhase } = args;
  onPhase?.("Sending encrypted collateral top-up…");
  const txHash = await collateralWallet.sendPrivately(BORROW.batcher, addAmount);
  onPhase?.("Signing collateral top-up…");
  const ts = Date.now();
  const sig = hexOf(await signer.signMessage(borrowMessage("topup", loan.venue, txHash, ts, loan.id), borrowMessagePayload("topup", loan.venue, txHash, ts, loan.id)));
  const newTotal = BigInt(loan.collateralAmount) + addAmount;
  const r = await fetch("/api/borrow/topup", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      loanId: loan.id,
      user: signer.publicKey,
      amount: addAmount.toString(),
      txHash,
      seal: sealAmount(collateralWallet.account.keys.PVK, addAmount),
      newCollateralSeal: sealAmount(collateralWallet.account.keys.PVK, newTotal),
      ts,
      sig,
    }),
  });
  const j = (await r.json()) as BorrowLoan & { error?: string };
  if (!r.ok) throw new Error(j.error ?? "Couldn't top up collateral");
  return j;
}

export async function repayBorrowLoan(args: {
  signer: CofferSigner;
  debtWallet: CofferWallet;
  loan: BorrowLoan;
  repayAmount: bigint;
  fullRepay: boolean;
  onPhase?: (p: string) => void;
}): Promise<BorrowLoan> {
  const { signer, debtWallet, loan, repayAmount, fullRepay, onPhase } = args;
  onPhase?.("Sending encrypted repayment…");
  const txHash = await debtWallet.sendPrivately(BORROW.batcher, repayAmount);
  onPhase?.("Signing repayment request…");
  const ts = Date.now();
  const sig = hexOf(await signer.signMessage(borrowMessage("repay", loan.venue, txHash, ts, loan.id), borrowMessagePayload("repay", loan.venue, txHash, ts, loan.id)));
  const curDebt = BigInt(loan.debtAmount);
  const nextDebt = fullRepay || repayAmount >= curDebt ? 0n : curDebt - repayAmount;
  const r = await fetch("/api/borrow/repay", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      loanId: loan.id,
      user: signer.publicKey,
      amount: repayAmount.toString(),
      fullRepay,
      txHash,
      seal: sealAmount(debtWallet.account.keys.PVK, repayAmount),
      newDebtSeal: nextDebt > 0n ? sealAmount(debtWallet.account.keys.PVK, nextDebt) : null,
      ts,
      sig,
    }),
  });
  const j = (await r.json()) as BorrowLoan & { error?: string };
  if (!r.ok) throw new Error(j.error ?? "Couldn't submit repayment");
  return j;
}
