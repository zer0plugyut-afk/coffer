import "server-only";
import crypto from "node:crypto";
import { Account, Address, BASE_FEE, Contract, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { BORROW, NETWORK, accountUrl, isG, isLegacyBlendLoan } from "@/lib/config";
import {
  computeLoanMetrics, xoxnoMinimumError, isBorrowAsset, isBorrowVenue, safeMaxLtvFor, verifyBorrowMessage,
  type BorrowAsset, type BorrowHistoryPoint, type BorrowLoan, type BorrowReserveMetrics, type BorrowResponse, type BorrowVenue, type BorrowVenueStats, type LoanEvent, type LoanStatus,
} from "@/lib/borrow-core";
import type { Sealed } from "@/lib/swap-core";
import { db } from "./db";
import { RPC_URL } from "./env";
import { getPrices } from "./prices";

export class BorrowError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/* ───────────── Cached live venue data (Soroban Testnet RPC + DefiLlama) ───────────── */

const CACHE_TTL_MS = 45_000;
type CachedMarket = { venues: Record<BorrowVenue, BorrowVenueStats>; prices: { XLM: number; USDC: number }; updatedAt: number };
const g = globalThis as unknown as {
  __cofferBorrowCache?: { data: CachedMarket | null; at: number; inflight?: Promise<CachedMarket> };
};
const cache = (g.__cofferBorrowCache ??= { data: null, at: 0 });

const dummyAcct = () => new Account(BORROW.batcher, "0");

async function simRead<T = unknown>(server: rpc.Server, contractId: string, method: string, args: xdr.ScVal[] = []): Promise<T | null> {
  try {
    const tx = new TransactionBuilder(dummyAcct(), { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
      .addOperation(new Contract(contractId).call(method, ...args))
      .setTimeout(30)
      .build();
    const res = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationSuccess(res) && res.result) return scValToNative(res.result.retval) as T;
  } catch { /* non-fatal */ }
  return null;
}

async function fetchLlama(slug: string): Promise<{ tvlUsd: number | null; history: BorrowHistoryPoint[] }> {
  try {
    const r = await fetch(`https://api.llama.fi/protocol/${slug}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return { tvlUsd: null, history: [] };
    const d = (await r.json()) as {
      currentChainTvls?: Record<string, number>;
      chainTvls?: Record<string, { tvl?: { date: number; totalLiquidityUSD: number }[] }>;
      tvl?: { date: number; totalLiquidityUSD: number }[];
    };
    const stellarTvl = typeof d.currentChainTvls?.Stellar === "number" ? d.currentChainTvls.Stellar : null;
    const stellarRaw = Array.isArray(d.chainTvls?.Stellar?.tvl) && d.chainTvls.Stellar.tvl.length >= 7 ? d.chainTvls.Stellar.tvl : null;
    const raw = stellarRaw ?? (Array.isArray(d.tvl) ? d.tvl : []);
    const cutoff = Date.now() / 1000 - 90 * 86_400;
    const recent = raw.filter((p) => typeof p.date === "number" && typeof p.totalLiquidityUSD === "number" && p.date >= cutoff);
    const pts = (recent.length >= 7 ? recent : raw.slice(-90)).map((p) => ({ ts: p.date * 1000, tvlUsd: p.totalLiquidityUSD }));
    const latest = stellarTvl ?? (pts.length ? pts[pts.length - 1]!.tvlUsd : null);
    return { tvlUsd: latest, history: pts };
  } catch {
    return { tvlUsd: null, history: [] };
  }
}

function parseBlendReserve(
  asset: BorrowAsset,
  contract: string,
  priceUsd: number,
  raw: { config?: Record<string, bigint | number>; data?: Record<string, bigint | number> } | null,
  bstopRate = 0.1,
): BorrowReserveMetrics {
  const c = raw?.config ?? {};
  const d = raw?.data ?? {};
  const bRate = Number(d.b_rate ?? 1_000_000_000_000n) / 1e12;
  const dRate = Number(d.d_rate ?? 1_000_000_000_000n) / 1e12;
  const supplied = (Number(d.b_supply ?? 0n) * bRate) / 1e7;
  const borrowed = (Number(d.d_supply ?? 0n) * dRate) / 1e7;
  const availableLiquidity = Math.max(0, supplied - borrowed);
  const util = supplied > 0 ? Math.min(1, borrowed / supplied) : 0;

  const targetUtil = Number(c.util ?? 9_000_000) / 1e7;
  const rBase = Number(c.r_base ?? 50_000) / 1e7;
  const rOne = Number(c.r_one ?? 500_000) / 1e7;
  const rTwo = Number(c.r_two ?? 1_000_000) / 1e7;
  const rThree = Number(c.r_three ?? 10_000_000) / 1e7;
  const irMod = Math.max(0.1, Number(d.ir_mod ?? 1_000_000n) / 1e7);

  let curIr: number;
  if (util <= targetUtil) {
    curIr = irMod * (rBase + (targetUtil > 0 ? util / targetUtil : 0) * rOne);
  } else if (util <= 0.95) {
    curIr = irMod * (rBase + rOne + ((util - targetUtil) / Math.max(0.01, 0.95 - targetUtil)) * rTwo);
  } else {
    curIr = irMod * (rBase + rOne + rTwo) + ((util - 0.95) / 0.05) * rThree;
  }
  const borrowAprPct = Math.max(0, curIr * 100);
  const supplyAprPct = Math.max(0, borrowAprPct * util * (1 - Math.min(0.5, bstopRate)));

  const cFactor = Number(c.c_factor ?? 9_800_000) / 1e7;
  const lFactor = Number(c.l_factor ?? 9_800_000) / 1e7;
  const maxLtvPct = Math.round(cFactor * lFactor * 1000) / 10;

  return {
    asset,
    symbol: asset,
    contract,
    priceUsd,
    supplied,
    borrowed,
    availableLiquidity,
    utilizationPct: util * 100,
    supplyAprPct,
    borrowAprPct,
    maxLtvPct,
    liquidationThresholdPct: maxLtvPct,
    cFactor,
    lFactor,
  };
}

const hubAssetScVal = (hubId: number, asset: string) =>
  xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("asset"), val: new Address(asset).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("hub_id"), val: nativeToScVal(hubId, { type: "u32" }) }),
  ]);

const stellarOracleAsset = (asset: string) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"), new Address(asset).toScVal()]);

async function loadMarkets(): Promise<CachedMarket> {
  const server = new rpc.Server(RPC_URL);
  const blendCfg = BORROW.venues.blend;
  const xoxnoCfg = BORROW.venues.xoxno;

  const [
    pricesFallback,
    blendLlama,
    xoxnoLlama,
    blendPoolCfg,
    blendXlmRaw,
    blendUsdcRaw,
    oracleXlmRaw,
    oracleUsdcRaw,
  ] = await Promise.all([
    getPrices().catch(() => null),
    fetchLlama(blendCfg.llamaSlug),
    fetchLlama(xoxnoCfg.llamaSlug),
    simRead<{ bstop_rate?: number }>(server, blendCfg.pool, "get_config"),
    simRead<{ config?: Record<string, bigint | number>; data?: Record<string, bigint | number> }>(server, blendCfg.pool, "get_reserve", [new Address(BORROW.xlmSac).toScVal()]),
    simRead<{ config?: Record<string, bigint | number>; data?: Record<string, bigint | number> }>(server, blendCfg.pool, "get_reserve", [new Address(BORROW.blendUsdcSac).toScVal()]),
    simRead<{ price?: bigint | number }>(server, blendCfg.oracle, "lastprice", [stellarOracleAsset(BORROW.xlmSac)]),
    simRead<{ price?: bigint | number }>(server, blendCfg.oracle, "lastprice", [stellarOracleAsset(BORROW.blendUsdcSac)]),
  ]);

  const xlmPriceUsd =
    oracleXlmRaw?.price && Number(oracleXlmRaw.price) > 0
      ? Number(oracleXlmRaw.price) / 1e7
      : pricesFallback?.prices?.XLM?.usd ?? 0.114;
  const usdcPriceUsd =
    oracleUsdcRaw?.price && Number(oracleUsdcRaw.price) > 0
      ? Number(oracleUsdcRaw.price) / 1e7
      : pricesFallback?.prices?.USDC?.usd ?? 1.0;

  const bstopRate = blendPoolCfg?.bstop_rate ? Number(blendPoolCfg.bstop_rate) / 1e7 : 0.1;
  const blendXlm = parseBlendReserve("XLM", BORROW.xlmSac, xlmPriceUsd, blendXlmRaw, bstopRate);
  const blendUsdc = parseBlendReserve("USDC", BORROW.blendUsdcSac, usdcPriceUsd, blendUsdcRaw, bstopRate);

  // XOXNO Lending Testnet (Hub 1, Spoke 2: XLM & USDC)
  const haXlm = hubAssetScVal(xoxnoCfg.hubId, BORROW.xlmSac);
  const haUsdc = hubAssetScVal(xoxnoCfg.hubId, BORROW.circleUsdcSac);
  const spokeVal = nativeToScVal(xoxnoCfg.spokeId, { type: "u32" });

  const [
    xXlmSup, xXlmBor, xXlmUtil, xXlmBr, xXlmDr, xXlmSpoke,
    xUsdcSup, xUsdcBor, xUsdcUtil, xUsdcBr, xUsdcDr, xUsdcSpoke,
  ] = await Promise.all([
    simRead<bigint>(server, xoxnoCfg.pool, "get_supplied_amount", [haXlm]),
    simRead<bigint>(server, xoxnoCfg.pool, "get_borrowed_amount", [haXlm]),
    simRead<bigint>(server, xoxnoCfg.pool, "get_utilisation", [haXlm]),
    simRead<bigint>(server, xoxnoCfg.pool, "get_borrow_rate", [haXlm]),
    simRead<bigint>(server, xoxnoCfg.pool, "get_deposit_rate", [haXlm]),
    simRead<{ loan_to_value?: number; liquidation_threshold?: number }>(server, xoxnoCfg.controller, "get_spoke_asset", [spokeVal, haXlm]),
    simRead<bigint>(server, xoxnoCfg.pool, "get_supplied_amount", [haUsdc]),
    simRead<bigint>(server, xoxnoCfg.pool, "get_borrowed_amount", [haUsdc]),
    simRead<bigint>(server, xoxnoCfg.pool, "get_utilisation", [haUsdc]),
    simRead<bigint>(server, xoxnoCfg.pool, "get_borrow_rate", [haUsdc]),
    simRead<bigint>(server, xoxnoCfg.pool, "get_deposit_rate", [haUsdc]),
    simRead<{ loan_to_value?: number; liquidation_threshold?: number }>(server, xoxnoCfg.controller, "get_spoke_asset", [spokeVal, haUsdc]),
  ]);

  const parseXoxno = (
    asset: BorrowAsset,
    contract: string,
    priceUsd: number,
    sup: bigint | null,
    bor: bigint | null,
    util: bigint | null,
    br: bigint | null,
    dr: bigint | null,
    spoke: { loan_to_value?: number; liquidation_threshold?: number } | null,
    fallbackLtv: number,
    fallbackLiq: number,
  ): BorrowReserveMetrics => {
    const supplied = Number(sup ?? 0n) / 1e7;
    const borrowed = Number(bor ?? 0n) / 1e7;
    const utilizationPct = util !== null ? (Number(util) / 1e27) * 100 : supplied > 0 ? (borrowed / supplied) * 100 : 0;
    const borrowAprPct = br !== null ? (Number(br) / 1e27) * 100 : 2.5;
    const supplyAprPct = dr !== null ? (Number(dr) / 1e27) * 100 : 0.4;
    const maxLtvPct = spoke?.loan_to_value ? spoke.loan_to_value / 100 : fallbackLtv;
    const liquidationThresholdPct = spoke?.liquidation_threshold ? spoke.liquidation_threshold / 100 : fallbackLiq;
    return {
      asset,
      symbol: asset,
      contract,
      priceUsd,
      supplied,
      borrowed,
      availableLiquidity: Math.max(0, supplied - borrowed),
      utilizationPct,
      supplyAprPct,
      borrowAprPct,
      maxLtvPct,
      liquidationThresholdPct,
      cFactor: liquidationThresholdPct / 100,
      lFactor: 1,
    };
  };

  const xoxnoXlm = parseXoxno("XLM", BORROW.xlmSac, xlmPriceUsd, xXlmSup, xXlmBor, xXlmUtil, xXlmBr, xXlmDr, xXlmSpoke, 68.47, 75.12);
  const xoxnoUsdc = parseXoxno("USDC", BORROW.circleUsdcSac, usdcPriceUsd, xUsdcSup, xUsdcBor, xUsdcUtil, xUsdcBr, xUsdcDr, xUsdcSpoke, 89.23, 91.56);

  const updatedAt = Date.now();
  return {
    prices: { XLM: xlmPriceUsd, USDC: usdcPriceUsd },
    updatedAt,
    venues: {
      blend: {
        id: "blend",
        name: blendCfg.name,
        subtitle: blendCfg.subtitle,
        logo: blendCfg.logo,
        url: blendCfg.url,
        contract: blendCfg.pool,
        contractUrl: accountUrl(blendCfg.pool),
        protocolTvlUsd: blendLlama.tvlUsd,
        testnetSuppliedUsd: blendXlm.supplied * xlmPriceUsd + blendUsdc.supplied * usdcPriceUsd,
        testnetBorrowedUsd: blendXlm.borrowed * xlmPriceUsd + blendUsdc.borrowed * usdcPriceUsd,
        reserves: { XLM: blendXlm, USDC: blendUsdc },
        history: blendLlama.history,
        updatedAt,
      },
      xoxno: {
        id: "xoxno",
        name: xoxnoCfg.name,
        subtitle: xoxnoCfg.subtitle,
        logo: xoxnoCfg.logo,
        url: xoxnoCfg.url,
        contract: xoxnoCfg.controller,
        contractUrl: accountUrl(xoxnoCfg.controller),
        protocolTvlUsd: xoxnoLlama.tvlUsd,
        testnetSuppliedUsd: xoxnoXlm.supplied * xlmPriceUsd + xoxnoUsdc.supplied * usdcPriceUsd,
        testnetBorrowedUsd: xoxnoXlm.borrowed * xlmPriceUsd + xoxnoUsdc.borrowed * usdcPriceUsd,
        reserves: { XLM: xoxnoXlm, USDC: xoxnoUsdc },
        history: xoxnoLlama.history,
        updatedAt,
      },
    },
  };
}

export async function getBorrowMarkets(): Promise<CachedMarket> {
  const fresh = cache.data && Date.now() - cache.at < CACHE_TTL_MS;
  if (fresh) return cache.data!;
  if (!cache.inflight) {
    cache.inflight = loadMarkets()
      .then((d) => {
        cache.data = d;
        cache.at = Date.now();
        return d;
      })
      .finally(() => {
        cache.inflight = undefined;
      });
  }
  return cache.data ?? (await cache.inflight);
}

/* ───────────── Loan CRUD & live risk enrichment ───────────── */

type LoanRow = {
  id: string; venue: BorrowVenue; user: string; collateral_asset: BorrowAsset; debt_asset: BorrowAsset;
  collateral_amount: string; debt_amount: string; collateral_seal: string | null; debt_seal: string | null; payout_seal: string | null;
  open_tx: string; settle_tx: string | null; payout_tx: string | null; status: LoanStatus; note: string | null;
  created_at: number; updated_at: number;
};

type EventRow = {
  id: string; loan_id: string; kind: LoanEvent["kind"]; user: string; tx_hash: string; amount: string;
  seal: string | null; status: LoanEvent["status"]; settle_tx: string | null; note: string | null;
  created_at: number; updated_at: number;
};

const toEvent = (r: EventRow): LoanEvent => ({
  id: r.id,
  loanId: r.loan_id,
  kind: r.kind,
  txHash: r.tx_hash,
  amount: r.amount,
  seal: r.seal ? (JSON.parse(r.seal) as Sealed) : null,
  status: r.status,
  settleTx: r.settle_tx,
  note: r.note,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function enrichLoan(row: LoanRow, market: CachedMarket, events: LoanEvent[]): BorrowLoan {
  const venueStats = market.venues[row.venue];
  const colReserve = venueStats.reserves[row.collateral_asset];
  const debtReserve = venueStats.reserves[row.debt_asset];
  const colAmt = Number(BigInt(row.collateral_amount)) / 1e7;
  const debtAmt = Number(BigInt(row.debt_amount)) / 1e7;
  const metrics = computeLoanMetrics({
    venue: row.venue,
    collateralAsset: row.collateral_asset,
    debtAsset: row.debt_asset,
    collateralAmount: colAmt,
    debtAmount: debtAmt,
    xlmPriceUsd: market.prices.XLM,
    usdcPriceUsd: market.prices.USDC,
    colReserve,
    debtReserve,
  });

  return {
    id: row.id,
    venue: row.venue,
    legacyBlend: isLegacyBlendLoan(row.venue, row.created_at),
    user: row.user,
    collateralAsset: row.collateral_asset,
    debtAsset: row.debt_asset,
    collateralAmount: row.collateral_amount,
    debtAmount: row.debt_amount,
    collateralSeal: row.collateral_seal ? (JSON.parse(row.collateral_seal) as Sealed) : null,
    debtSeal: row.debt_seal ? (JSON.parse(row.debt_seal) as Sealed) : null,
    payoutSeal: row.payout_seal ? (JSON.parse(row.payout_seal) as Sealed) : null,
    ...metrics,
    borrowAprPct: debtReserve.borrowAprPct,
    status: row.status,
    openTx: row.open_tx,
    settleTx: row.settle_tx,
    payoutTx: row.payout_tx,
    note: row.note,
    events,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function borrowOverview(address: string | null): Promise<BorrowResponse> {
  const market = await getBorrowMarkets();
  if (!address || !isG(address)) {
    return { venues: market.venues, loans: [], prices: market.prices, updatedAt: market.updatedAt };
  }
  const d = db();
  const rows = d.prepare("SELECT * FROM loans WHERE user = ? ORDER BY created_at DESC LIMIT 60").all(address) as LoanRow[];
  const loans: BorrowLoan[] = rows.map((r) => {
    const evs = (d.prepare("SELECT * FROM loan_events WHERE loan_id = ? ORDER BY created_at DESC LIMIT 20").all(r.id) as EventRow[]).map(toEvent);
    return enrichLoan(r, market, evs);
  });
  return { venues: market.venues, loans, prices: market.prices, updatedAt: market.updatedAt };
}

export type OpenLoanInput = {
  venue: BorrowVenue;
  user: string;
  collateralAsset: BorrowAsset;
  debtAsset: BorrowAsset;
  collateralAmount: string;
  debtAmount: string;
  txHash: string;
  collateralSeal?: Sealed | null;
  debtSeal?: Sealed | null;
  ts: number;
  sig: string;
};

export async function openLoan(input: OpenLoanInput): Promise<BorrowLoan> {
  if (!isBorrowVenue(input.venue)) throw new BorrowError("Pick Blend or XOXNO Lending.");
  if (!isG(input.user)) throw new BorrowError("Invalid account address.");
  if (!isBorrowAsset(input.collateralAsset) || !isBorrowAsset(input.debtAsset) || input.collateralAsset === input.debtAsset) {
    throw new BorrowError("Collateral and borrow assets must be different (USDC and XLM).");
  }
  if (!/^[0-9a-f]{64}$/i.test(input.txHash)) throw new BorrowError("Invalid Stellar transaction hash.");
  if (!verifyBorrowMessage(input.user, "open", input.venue, input.txHash, input.ts, input.sig, "")) {
    throw new BorrowError("Signature didn't match this borrow request.", 401);
  }
  const colStroops = BigInt(input.collateralAmount || "0");
  const debtStroops = BigInt(input.debtAmount || "0");
  if (colStroops <= 0n || debtStroops <= 0n) throw new BorrowError("Collateral and borrow amounts must be greater than zero.");
  const minimumError = xoxnoMinimumError(input.venue, input.collateralAsset, colStroops);
  if (minimumError && !db().prepare("SELECT id FROM loans WHERE open_tx = ?").get(input.txHash)) throw new BorrowError(minimumError);

  const market = await getBorrowMarkets();
  const venueStats = market.venues[input.venue];
  const colReserve = venueStats.reserves[input.collateralAsset];
  const debtReserve = venueStats.reserves[input.debtAsset];
  const metrics = computeLoanMetrics({
    venue: input.venue,
    collateralAsset: input.collateralAsset,
    debtAsset: input.debtAsset,
    collateralAmount: Number(colStroops) / 1e7,
    debtAmount: Number(debtStroops) / 1e7,
    xlmPriceUsd: market.prices.XLM,
    usdcPriceUsd: market.prices.USDC,
    colReserve,
    debtReserve,
  });

  const safeCap = safeMaxLtvFor(input.venue, colReserve, debtReserve);
  if (metrics.ltvPct > safeCap + 0.1) {
    throw new BorrowError(`Requested LTV (${metrics.ltvPct.toFixed(1)}%) exceeds the safe opening limit (${safeCap.toFixed(1)}%).`);
  }

  const now = Date.now();
  const loanId = crypto.randomUUID();
  const eventId = crypto.randomUUID();
  const d = db();
  const existing = d.prepare("SELECT * FROM loans WHERE open_tx = ?").get(input.txHash) as LoanRow | undefined;
  if (existing) {
    const evs = (d.prepare("SELECT * FROM loan_events WHERE loan_id = ? ORDER BY created_at DESC").all(existing.id) as EventRow[]).map(toEvent);
    return enrichLoan(existing, market, evs);
  }

  d.prepare(
    `INSERT INTO loans (id, venue, user, collateral_asset, debt_asset, collateral_amount, debt_amount, collateral_seal, debt_seal, open_tx, status, note, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    loanId,
    input.venue,
    input.user,
    input.collateralAsset,
    input.debtAsset,
    colStroops.toString(),
    debtStroops.toString(),
    input.collateralSeal ? JSON.stringify(input.collateralSeal) : null,
    input.debtSeal ? JSON.stringify(input.debtSeal) : null,
    input.txHash,
    "pending",
    "Queued for pooled settlement",
    now,
    now,
  );

  d.prepare(
    `INSERT INTO loan_events (id, loan_id, kind, user, tx_hash, amount, seal, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    eventId,
    loanId,
    "open",
    input.user,
    input.txHash,
    colStroops.toString(),
    input.collateralSeal ? JSON.stringify(input.collateralSeal) : null,
    "submitted",
    now,
    now,
  );

  const row = d.prepare("SELECT * FROM loans WHERE id = ?").get(loanId) as LoanRow;
  const evs = (d.prepare("SELECT * FROM loan_events WHERE loan_id = ? ORDER BY created_at DESC").all(loanId) as EventRow[]).map(toEvent);
  return enrichLoan(row, market, evs);
}

export type TopUpInput = {
  loanId: string;
  user: string;
  amount: string;
  txHash: string;
  seal?: Sealed | null;
  newCollateralSeal?: Sealed | null;
  ts: number;
  sig: string;
};

export async function topUpLoan(input: TopUpInput): Promise<BorrowLoan> {
  if (!isG(input.user)) throw new BorrowError("Invalid account address.");
  if (!/^[0-9a-f]{64}$/i.test(input.txHash)) throw new BorrowError("Invalid Stellar transaction hash.");
  const d = db();
  const row = d.prepare("SELECT * FROM loans WHERE id = ?").get(input.loanId) as LoanRow | undefined;
  if (!row || row.user !== input.user) throw new BorrowError("Loan not found for this account.", 404);
  if (row.status === "closed" || row.status === "rejected") throw new BorrowError("Closed loans can't be topped up.");
  if (!verifyBorrowMessage(input.user, "topup", row.venue, input.txHash, input.ts, input.sig, row.id)) {
    throw new BorrowError("Signature didn't match this collateral top-up.", 401);
  }
  const addStroops = BigInt(input.amount || "0");
  if (addStroops <= 0n) throw new BorrowError("Top-up amount must be greater than zero.");

  const now = Date.now();
  const newCol = BigInt(row.collateral_amount) + addStroops;
  d.prepare("UPDATE loans SET collateral_amount = ?, collateral_seal = COALESCE(?, collateral_seal), updated_at = ? WHERE id = ?").run(
    newCol.toString(),
    input.newCollateralSeal ? JSON.stringify(input.newCollateralSeal) : null,
    now,
    row.id,
  );
  d.prepare(
    `INSERT OR IGNORE INTO loan_events (id, loan_id, kind, user, tx_hash, amount, seal, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    crypto.randomUUID(),
    row.id,
    "topup",
    input.user,
    input.txHash,
    addStroops.toString(),
    input.seal ? JSON.stringify(input.seal) : null,
    "submitted",
    now,
    now,
  );

  const market = await getBorrowMarkets();
  const updated = d.prepare("SELECT * FROM loans WHERE id = ?").get(row.id) as LoanRow;
  const evs = (d.prepare("SELECT * FROM loan_events WHERE loan_id = ? ORDER BY created_at DESC").all(row.id) as EventRow[]).map(toEvent);
  return enrichLoan(updated, market, evs);
}

export type RepayInput = {
  loanId: string;
  user: string;
  amount: string;
  fullRepay?: boolean;
  txHash: string;
  seal?: Sealed | null;
  newDebtSeal?: Sealed | null;
  ts: number;
  sig: string;
};

export async function repayLoan(input: RepayInput): Promise<BorrowLoan> {
  if (!isG(input.user)) throw new BorrowError("Invalid account address.");
  if (!/^[0-9a-f]{64}$/i.test(input.txHash)) throw new BorrowError("Invalid Stellar transaction hash.");
  const d = db();
  const row = d.prepare("SELECT * FROM loans WHERE id = ?").get(input.loanId) as LoanRow | undefined;
  if (!row || row.user !== input.user) throw new BorrowError("Loan not found for this account.", 404);
  if (row.status === "closed" || row.status === "rejected") throw new BorrowError("This loan is already closed.");
  if (!verifyBorrowMessage(input.user, "repay", row.venue, input.txHash, input.ts, input.sig, row.id)) {
    throw new BorrowError("Signature didn't match this repayment.", 401);
  }
  const payStroops = BigInt(input.amount || "0");
  if (payStroops <= 0n) throw new BorrowError("Repayment amount must be greater than zero.");

  const curDebt = BigInt(row.debt_amount);
  const nextDebt = input.fullRepay || payStroops >= curDebt ? 0n : curDebt - payStroops;
  const nextStatus: LoanStatus = nextDebt === 0n ? "repaying" : row.status;
  const now = Date.now();

  d.prepare("UPDATE loans SET debt_amount = ?, debt_seal = COALESCE(?, debt_seal), status = ?, note = ?, updated_at = ? WHERE id = ?").run(
    nextDebt.toString(),
    input.newDebtSeal ? JSON.stringify(input.newDebtSeal) : null,
    nextStatus,
    nextDebt === 0n ? "Full repayment submitted — returning encrypted collateral" : "Partial repayment queued",
    now,
    row.id,
  );
  d.prepare(
    `INSERT OR IGNORE INTO loan_events (id, loan_id, kind, user, tx_hash, amount, seal, status, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    crypto.randomUUID(),
    row.id,
    "repay",
    input.user,
    input.txHash,
    payStroops.toString(),
    input.seal ? JSON.stringify(input.seal) : null,
    "submitted",
    now,
    now,
  );

  const market = await getBorrowMarkets();
  const updated = d.prepare("SELECT * FROM loans WHERE id = ?").get(row.id) as LoanRow;
  const evs = (d.prepare("SELECT * FROM loan_events WHERE loan_id = ? ORDER BY created_at DESC").all(row.id) as EventRow[]).map(toEvent);
  return enrichLoan(updated, market, evs);
}
