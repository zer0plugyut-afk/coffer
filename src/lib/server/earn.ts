import "server-only";
import { Address, Asset, BASE_FEE, Contract, Horizon, Keypair, Operation, TransactionBuilder, rpc, scValToNative } from "@stellar/stellar-sdk";
import { EARN, NETWORK, accountUrl, isG } from "@/lib/config";
import {
  MIN_DEPOSIT, isEarnVenue, verifyEarnMessage,
  type EarnBatch, type EarnHistoryPoint, type EarnKind, type EarnRequest, type EarnResponse, type EarnVenue, type EarnVenueStats,
} from "@/lib/earn-core";
import type { Sealed } from "@/lib/swap-core";
import { db } from "./db";
import { HORIZON_URL, RPC_URL } from "./env";
import { getPrices } from "./prices";

export class EarnError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

type ReqRow = {
  id: string; venue: string | null; kind: EarnKind; user: string; tx_hash: string; seal: string | null; payout_seal: string | null;
  payout_tx: string | null; batch_id: string | null; status: EarnRequest["status"]; steps: string; note: string | null; created_at: number; updated_at: number;
};

/** Never returns the plaintext amounts the batcher keeps; only the seals made to the user's own viewing key. */
const toReq = (r: ReqRow): EarnRequest => ({
  id: r.id,
  venue: isEarnVenue(r.venue) ? r.venue : "blend",
  kind: r.kind,
  user: r.user,
  txHash: r.tx_hash,
  seal: r.seal ? (JSON.parse(r.seal) as Sealed) : null,
  payoutSeal: r.payout_seal ? (JSON.parse(r.payout_seal) as Sealed) : null,
  payoutTx: r.payout_tx,
  batchId: r.batch_id,
  status: r.status,
  steps: JSON.parse(r.steps),
  note: r.note,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/* ───────────── Cached live venue data (DefiLlama + Stellar Testnet RPC + CoinGecko XLM price) ───────────── */

const VENUES_TTL_MS = 5 * 60_000;
const g = globalThis as unknown as {
  __cofferEarnVenues?: { data: Record<EarnVenue, EarnVenueStats> | null; at: number; inflight?: Promise<Record<EarnVenue, EarnVenueStats>> };
};
const venueCache = (g.__cofferEarnVenues ??= { data: null, at: 0 });

async function simRead<T = unknown>(server: rpc.Server, contractId: string, method: string, args: ReturnType<Address["toScVal"]>[] = []): Promise<T | null> {
  try {
    const acct = await server.getAccount(EARN.batcher);
    const c = new Contract(contractId);
    const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
      .addOperation(c.call(method, ...args))
      .setTimeout(30)
      .build();
    const res = await server.simulateTransaction(tx);
    if (rpc.Api.isSimulationSuccess(res) && res.result) return scValToNative(res.result.retval) as T;
  } catch { /* non-fatal */ }
  return null;
}

async function fetchLlamaProtocol(slug: string): Promise<{ tvlUsd: number | null; history: EarnHistoryPoint[] }> {
  try {
    const r = await fetch(`https://api.llama.fi/protocol/${slug}`, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return { tvlUsd: null, history: [] };
    const d = (await r.json()) as {
      currentChainTvls?: Record<string, number>;
      tvl?: { date: number; totalLiquidityUSD: number }[];
    };
    const stellarTvl = typeof d.currentChainTvls?.Stellar === "number" ? d.currentChainTvls.Stellar : null;
    const raw = Array.isArray(d.tvl) ? d.tvl : [];
    const cutoff = Date.now() / 1000 - 90 * 86_400;
    const recent = raw.filter((p) => typeof p.date === "number" && typeof p.totalLiquidityUSD === "number" && p.date >= cutoff);
    const pts = (recent.length >= 7 ? recent : raw.slice(-90)).map((p) => ({ ts: p.date * 1000, tvlUsd: p.totalLiquidityUSD }));
    const latest = stellarTvl ?? (pts.length ? pts[pts.length - 1]!.tvlUsd : null);
    return { tvlUsd: latest, history: pts };
  } catch {
    return { tvlUsd: null, history: [] };
  }
}

function computeBlendMetrics(reserve: {
  config: Record<string, bigint | number>;
  data: Record<string, bigint | number>;
} | null) {
  if (!reserve?.data || !reserve?.config) {
    return { totalSupplyXlm: null, sharePriceXlm: null, utilization: null, supplyApr: null };
  }
  const S7 = 1e7;
  const S12 = 1e12;
  const bRate = Number(reserve.data.b_rate) / S12;
  const dRate = Number(reserve.data.d_rate) / S12;
  const totalSupplyXlm = (Number(reserve.data.b_supply) / S7) * bRate;
  const totalBorrowXlm = (Number(reserve.data.d_supply) / S7) * dRate;
  const util = totalSupplyXlm > 0 ? Math.min(1, totalBorrowXlm / totalSupplyXlm) : 0;

  const targetUtil = Number(reserve.config.util) / S7;
  const maxUtil = Number(reserve.config.max_util) / S7;
  const rBase = Number(reserve.config.r_base) / S7;
  const rOne = Number(reserve.config.r_one) / S7;
  const rTwo = Number(reserve.config.r_two) / S7;
  const rThree = Number(reserve.config.r_three) / S7;
  const irMod = Number(reserve.data.ir_mod) / S7;

  let borrowApr = 0;
  if (util <= targetUtil) borrowApr = (rBase + (util / Math.max(targetUtil, 1e-6)) * rOne) * irMod;
  else if (util <= maxUtil) borrowApr = (rBase + rOne + ((util - targetUtil) / Math.max(maxUtil - targetUtil, 1e-6)) * rTwo) * irMod;
  else borrowApr = (rBase + rOne + rTwo) * irMod + ((util - maxUtil) / Math.max(1 - maxUtil, 1e-6)) * rThree;

  const supplyApr = borrowApr * util * 0.9 * 100; // 10% backstop take rate
  return {
    totalSupplyXlm,
    sharePriceXlm: bRate,
    utilization: util * 100,
    supplyApr,
  };
}

async function fetchLiveVenues(): Promise<Record<EarnVenue, EarnVenueStats>> {
  const server = new rpc.Server(RPC_URL);
  const [prices, blendLlama, defindexLlama, blendReserve, dfFunds, dfSupply] = await Promise.all([
    getPrices().catch(() => ({ prices: {} as Record<string, { usd: number }>, updatedAt: "", stale: true })),
    fetchLlamaProtocol(EARN.venues.blend.llamaSlug),
    fetchLlamaProtocol(EARN.venues.defindex.llamaSlug),
    simRead<{ config: Record<string, bigint | number>; data: Record<string, bigint | number> }>(
      server,
      EARN.venues.blend.pool,
      "get_reserve",
      [new Address(EARN.venues.blend.asset).toScVal()],
    ),
    simRead<{ total_amount: bigint | string; idle_amount: bigint | string; invested_amount: bigint | string }[]>(
      server,
      EARN.venues.defindex.vault,
      "fetch_total_managed_funds",
    ),
    simRead<bigint | string>(server, EARN.venues.defindex.vault, "total_supply"),
  ]);

  const xlmPriceUsd = typeof prices.prices.XLM?.usd === "number" ? prices.prices.XLM.usd : null;
  const blendOnChain = computeBlendMetrics(blendReserve);

  const dfTotalStroops = dfFunds?.[0]?.total_amount !== undefined ? Number(dfFunds[0].total_amount) : null;
  const dfSupplyRaw = dfSupply !== null && dfSupply !== undefined ? Number(dfSupply) : null;
  const dfTvlXlm = dfTotalStroops !== null ? dfTotalStroops / 1e7 : null;
  // 1 cEARN (7 decimals) = 1,000 raw DFXV units so sharePriceXlm ≈ 1.67 XLM/cEARN
  const dfSharePriceXlm = dfTotalStroops !== null && dfSupplyRaw && dfSupplyRaw > 0 ? dfTotalStroops / dfSupplyRaw / 1000 : 1;

  const ts = Date.now();
  const out: Record<EarnVenue, EarnVenueStats> = {
    blend: {
      id: "blend",
      name: EARN.venues.blend.name,
      subtitle: EARN.venues.blend.subtitle,
      logo: EARN.venues.blend.logo,
      url: EARN.venues.blend.url,
      contract: EARN.venues.blend.pool,
      contractUrl: accountUrl(EARN.venues.blend.pool),
      protocolTvlUsd: blendLlama.tvlUsd,
      testnetTvlXlm: blendOnChain.totalSupplyXlm,
      testnetTvlUsd: blendOnChain.totalSupplyXlm !== null && xlmPriceUsd !== null ? blendOnChain.totalSupplyXlm * xlmPriceUsd : null,
      sharePriceXlm: (() => {
        const scale = (EARN.venues.blend as { shareScale?: { unitRate: string; poolRateAtMigration: string } }).shareScale;
        if (!scale || blendOnChain.sharePriceXlm === null) return blendOnChain.sharePriceXlm;
        // cBLEND stays priced in the pre-migration Blend V2 bToken unit, grown by v2.1's b_rate since the move.
        return (Number(scale.unitRate) / 1e12) * ((blendOnChain.sharePriceXlm * 1e12) / Number(scale.poolRateAtMigration));
      })(),
      supplyApr: blendOnChain.supplyApr,
      utilization: blendOnChain.utilization,
      xlmPriceUsd,
      history: blendLlama.history,
      updatedAt: ts,
    },
    defindex: {
      id: "defindex",
      name: EARN.venues.defindex.name,
      subtitle: EARN.venues.defindex.subtitle,
      logo: EARN.venues.defindex.logo,
      url: EARN.venues.defindex.url,
      contract: EARN.venues.defindex.vault,
      contractUrl: accountUrl(EARN.venues.defindex.vault),
      protocolTvlUsd: defindexLlama.tvlUsd,
      testnetTvlXlm: dfTvlXlm,
      testnetTvlUsd: dfTvlXlm !== null && xlmPriceUsd !== null ? dfTvlXlm * xlmPriceUsd : null,
      sharePriceXlm: dfSharePriceXlm,
      supplyApr: blendOnChain.supplyApr,
      utilization: blendOnChain.utilization,
      xlmPriceUsd,
      history: defindexLlama.history,
      updatedAt: ts,
    },
  };
  return out;
}

export async function getEarnVenues(): Promise<Record<EarnVenue, EarnVenueStats>> {
  if (venueCache.data && Date.now() - venueCache.at < VENUES_TTL_MS) return venueCache.data;
  venueCache.inflight ??= fetchLiveVenues()
    .then((v) => {
      venueCache.data = v;
      venueCache.at = Date.now();
      return v;
    })
    .finally(() => {
      venueCache.inflight = undefined;
    });
  return venueCache.inflight;
}

export async function earnOverview(address: string | null): Promise<EarnResponse> {
  const d = db();
  const venues = await getEarnVenues();
  const requests = address
    ? (d.prepare("SELECT * FROM earn_requests WHERE user = ? ORDER BY created_at DESC LIMIT 200").all(address) as ReqRow[]).map(toReq)
    : [];
  const batches = (
    d.prepare("SELECT id, venue, kind, total, status, created_at, updated_at FROM earn_batches ORDER BY created_at DESC LIMIT 40").all() as {
      id: string; venue: string | null; kind: EarnKind; total: string; status: string; created_at: number; updated_at: number;
    }[]
  ).map((b): EarnBatch => ({
    id: b.id,
    venue: isEarnVenue(b.venue) ? b.venue : "blend",
    kind: b.kind,
    total: b.total,
    status: b.status,
    createdAt: b.created_at,
    updatedAt: b.updated_at,
  }));
  return { venues, requests, batches };
}

export type SubmitEarn = { venue?: EarnVenue; kind: EarnKind; user: string; txHash: string; seal: Sealed; ts: number; sig: string };

export function submitEarn(p: SubmitEarn): EarnRequest {
  const venue: EarnVenue = isEarnVenue(p.venue) ? p.venue : "blend";
  if (p.kind !== "deposit" && p.kind !== "redeem") throw new EarnError("Unknown request");
  if (!isG(p.user)) throw new EarnError("Invalid Stellar address");
  if (!/^[0-9a-f]{64}$/i.test(p.txHash)) throw new EarnError("Invalid transaction hash");
  if (!p.seal?.R || !p.seal?.c || !p.seal?.n) throw new EarnError("Missing amount seal");
  if (!verifyEarnMessage(p.user, p.kind, p.txHash, p.ts, p.sig, venue)) throw new EarnError("Signature didn't match", 401);
  const d = db();
  const existing = d.prepare("SELECT * FROM earn_requests WHERE tx_hash = ?").get(p.txHash) as ReqRow | undefined;
  if (existing) return toReq(existing);
  const now = Date.now();
  const id = "er_" + now.toString(36) + Math.random().toString(36).slice(2, 8);
  d.prepare(
    "INSERT INTO earn_requests (id, venue, kind, user, tx_hash, seal, status, steps, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
  ).run(id, venue, p.kind, p.user, p.txHash, JSON.stringify(p.seal), "submitted", JSON.stringify([{ s: "submitted", at: now, tx: p.txHash }]), now, now);
  return toReq(d.prepare("SELECT * FROM earn_requests WHERE id = ?").get(id) as ReqRow);
}

/** Legacy USDC faucet kept for Assets page compatibility. */
const FAUCET_AMOUNT = "10000";
const FAUCET_EVERY = 60 * 60_000;
const ipHits = new Map<string, number[]>();

export async function claimEarnFaucet(address: string, ip: string): Promise<{ hash: string; amount: string }> {
  if (!isG(address)) throw new EarnError("Enter a Stellar account that starts with G");
  const hits = (ipHits.get(ip) ?? []).filter((x) => Date.now() - x < FAUCET_EVERY);
  if (hits.length >= 10) throw new EarnError("Too many faucet claims from here. Try again later.", 429);
  const d = db();
  const last = d.prepare("SELECT last_at FROM earn_faucet WHERE address = ?").get(address) as { last_at: number } | undefined;
  if (last && Date.now() - last.last_at < FAUCET_EVERY) {
    const mins = Math.ceil((FAUCET_EVERY - (Date.now() - last.last_at)) / 60_000);
    throw new EarnError(`You already got test USDC. Try again in ${mins} min.`, 429);
  }
  const secret = process.env.COFFER_OPERATOR_SECRET;
  if (!secret) throw new EarnError("The faucet isn't set up on this server.", 503);
  const hz = new Horizon.Server(HORIZON_URL);
  const acct = await hz.loadAccount(address).catch(() => null);
  if (!acct) throw new EarnError("Get test XLM first, so your account exists on Testnet.", 409);
  if (!acct.balances.some((b) => "asset_code" in b && b.asset_code === "USDC" && b.asset_issuer === EARN.usdcIssuer)) throw new EarnError("Add USDC to your account first.", 409);
  const op = Keypair.fromSecret(secret);
  const src = await hz.loadAccount(op.publicKey());
  const tx = new TransactionBuilder(src, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
    .addOperation(Operation.payment({ destination: address, asset: new Asset("USDC", EARN.usdcIssuer), amount: FAUCET_AMOUNT }))
    .setTimeout(60).build();
  tx.sign(op);
  try {
    const r = await hz.submitTransaction(tx);
    d.prepare("INSERT OR REPLACE INTO earn_faucet (address, last_at) VALUES (?, ?)").run(address, Date.now());
    ipHits.set(ip, [...hits, Date.now()]);
    return { hash: r.hash, amount: (BigInt(FAUCET_AMOUNT) * 10_000_000n).toString() };
  } catch {
    throw new EarnError("The faucet is busy. Try again in a minute.", 502);
  }
}

export { MIN_DEPOSIT, claimEarnFaucet as earnFaucet };
