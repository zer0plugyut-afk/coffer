import "server-only";
import { db } from "./db";

/** Mainnet USD prices for the underlying assets of Coffer's confidential tokens, cached on the server. */
export const PRICE_IDS: Record<string, string> = { XLM: "stellar", USDC: "usd-coin", EURC: "euro-coin", WBTC: "wrapped-bitcoin", USDT: "tether" };
const TTL_MS = 60_000;

export type PriceEntry = { usd: number; change24h: number | null; sparkline: number[] };
export type PriceBook = { prices: Record<string, PriceEntry>; updatedAt: string; stale: boolean };

type Cache = { book?: PriceBook; at: number; inflight?: Promise<PriceBook> };
const g = globalThis as unknown as { __cofferPrices?: Cache };
g.__cofferPrices ??= { at: 0 };
const cache = g.__cofferPrices;

function loadStored(): PriceBook | undefined {
  try {
    const r = db().prepare("SELECT v FROM meta WHERE k = 'prices:last'").get() as { v: string } | undefined;
    return r ? { ...(JSON.parse(r.v) as PriceBook), stale: true } : undefined;
  } catch {
    return undefined;
  }
}

function downsample(xs: number[], n = 42): number[] {
  if (xs.length <= n) return xs;
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(xs[Math.round((i * (xs.length - 1)) / (n - 1))]!);
  return out;
}

async function fetchPrices(): Promise<PriceBook> {
  const key = process.env.COINGECKO_API_KEY;
  const ids = Object.values(PRICE_IDS).join(",");
  const qs = `vs_currency=usd&ids=${ids}&sparkline=true&price_change_percentage=24h`;
  const urls: { url: string; headers: Record<string, string> }[] = [];
  if (key) urls.push({ url: `https://pro-api.coingecko.com/api/v3/coins/markets?${qs}`, headers: { "x-cg-pro-api-key": key } });
  urls.push({ url: `https://api.coingecko.com/api/v3/coins/markets?${qs}`, headers: {} });
  let lastErr = "no response";
  for (const u of urls) {
    try {
      const r = await fetch(u.url, { headers: { accept: "application/json", ...u.headers }, signal: AbortSignal.timeout(10_000), cache: "no-store" });
      if (!r.ok) { lastErr = `HTTP ${r.status}`; continue; }
      const list = (await r.json()) as { id: string; current_price: number | null; price_change_percentage_24h_in_currency?: number | null; price_change_percentage_24h?: number | null; sparkline_in_7d?: { price?: number[] } }[];
      if (!Array.isArray(list)) { lastErr = "unexpected response"; continue; }
      const prices: Record<string, PriceEntry> = {};
      for (const [sym, id] of Object.entries(PRICE_IDS)) {
        const c = list.find((x) => x.id === id);
        if (!c || typeof c.current_price !== "number") continue;
        const ch = c.price_change_percentage_24h_in_currency ?? c.price_change_percentage_24h ?? null;
        prices[sym] = { usd: c.current_price, change24h: typeof ch === "number" ? ch : null, sparkline: downsample((c.sparkline_in_7d?.price ?? []).filter((p) => typeof p === "number")) };
      }
      if (!Object.keys(prices).length) { lastErr = "no prices"; continue; }
      return { prices, updatedAt: new Date().toISOString(), stale: false };
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(lastErr);
}

export async function getPrices(): Promise<PriceBook> {
  cache.book ??= loadStored();
  if (cache.book && !cache.book.stale && Date.now() - cache.at < TTL_MS) return cache.book;
  if (cache.book && cache.book.stale && cache.at && Date.now() - cache.at < TTL_MS) return cache.book;
  cache.inflight ??= fetchPrices()
    .then((b) => {
      cache.book = b;
      cache.at = Date.now();
      try { db().prepare("INSERT INTO meta (k, v) VALUES ('prices:last', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(JSON.stringify(b)); } catch { /* cache only */ }
      return b;
    })
    .catch((e) => {
      console.error("[prices]", e instanceof Error ? e.message : e);
      cache.at = Date.now();
      if (cache.book) return { ...cache.book, stale: true };
      return { prices: {}, updatedAt: new Date().toISOString(), stale: true };
    })
    .finally(() => { cache.inflight = undefined; });
  return cache.inflight;
}
