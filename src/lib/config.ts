import deployment from "./deployment.json";

/** Stellar Testnet deployment Coffer runs on (OpenZeppelin stellar-confidential v0.8.0). Written by scripts/setup-testnet.mjs. */
export const NETWORK = {
  name: "Testnet",
  passphrase: "Test SDF Network ; September 2015",
  explorer: "https://stellar.expert/explorer/testnet",
} as const;

export const CONTRACTS = {
  /** cXLM: a vanilla confidential token over native XLM, deployed through the OpenZeppelin factory. */
  token: deployment.token,
  /** Shared OpenZeppelin verifier registry (circuit verification keys). */
  verifier: deployment.verifier,
  /** Coffer's auditor registry (OpenZeppelin ConfidentialAuditor). Id 0 is Coffer's Testnet auditor; each Safe gets its own id. */
  auditor: deployment.auditor,
  factory: deployment.factory,
  xlmSac: deployment.xlmSac,
  /** Coffer's RFQ settler (contracts/coffer-swap): both confidential legs of a swap settle in one call. */
  swap: deployment.swap.contract,
} as const;

/** Uploaded wasm every Coffer Safe is deployed from (contracts/coffer-safe). */
export const SAFE_WASM_HASH = deployment.safeWasmHash;
/** The account that manages Coffer's auditor registry. */
export const OPERATOR = deployment.operator;

/** Ledger the default token was deployed at (first-sync start point; the RPC clamps to its window). */
export const DEPLOYED_LEDGER: number = deployment.deployedAtLedger;
/** Personal wallets register under Coffer's Testnet auditor, id 0. */
export const AUDITOR_ID = 0;
export const DECIMALS = 7;

export type TokenInfo = {
  contract: string;
  symbol: string;
  name: string;
  underlying: string;
  underlyingSymbol: string;
  decimals: number;
  factory: string;
  live?: boolean;
  /** Set for tokens over a classic Stellar asset (USDC / USDT): its issuer, so wallets need a trustline. */
  issuer?: string;
};

type Deployed = { underlying: string; confidential: string; issuer?: string };
const TEST = (deployment as unknown as { testTokens?: Record<string, Deployed> }).testTokens ?? {};
const extra = (code: string, name: string): TokenInfo[] =>
  TEST[code] ? [{ contract: TEST[code].confidential, symbol: `c${code}`, name: `Confidential ${code}`, underlying: TEST[code].underlying, underlyingSymbol: code, decimals: DECIMALS, factory: CONTRACTS.factory, ...(TEST[code].issuer ? { issuer: TEST[code].issuer } : {}) }] : [];

/** The five tokens Coffer supports: cXLM over native Testnet XLM, plus test cUSDC, cEURC, cWBTC and cUSDT. */
export const DEFAULT_TOKENS: TokenInfo[] = [
  { contract: CONTRACTS.token, symbol: "cXLM", name: "Confidential XLM", underlying: CONTRACTS.xlmSac, underlyingSymbol: "XLM", decimals: DECIMALS, factory: CONTRACTS.factory },
  ...extra("USDC", "USD Coin"),
  ...extra("EURC", "Euro Coin"),
  ...extra("WBTC", "Wrapped Bitcoin"),
  ...extra("USDT", "Tether USD"),
];

/** Token lookup helpers (work in the browser and on the server). */
export const tokenByContract = (c: string | null | undefined) => [...DEFAULT_TOKENS, ...BORROW_TOKENS, ...EARN_TOKENS].find((t) => t.contract === c) ?? DEFAULT_TOKENS[0]!;
export const tokenByUnderlying = (u: string | null | undefined) => DEFAULT_TOKENS.find((t) => t.underlying === u);
export const isCofferToken = (c: string) => DEFAULT_TOKENS.some((t) => t.contract === c);
export const isUnderlying = (c: string) => DEFAULT_TOKENS.some((t) => t.underlying === c);
/** Logo file for a public or confidential symbol ("USDC" or "cUSDC"). */
export const tokenLogo = (symbol: string) => `/tokens/${symbol.replace(/^c(?=[A-Z])/, "").toLowerCase()}.svg`;
export const isConfidentialSymbol = (symbol: string) => /^c[A-Z]/.test(symbol);

export const short = (a: string, n = 4) => (a && a.length > n * 2 + 1 ? `${a.slice(0, n)}…${a.slice(-n)}` : a);
export const isG = (a: string) => /^G[A-Z2-7]{55}$/.test(a);
export const isC = (a: string) => /^C[A-Z2-7]{55}$/.test(a);

/** Stroops (bigint, 7 decimals) → "1,234.5678" */
export function fmtAmount(v: bigint | string | number, decimals = DECIMALS, max = 4): string {
  const n = typeof v === "bigint" ? v : BigInt(v);
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  let frac = (abs % base).toString().padStart(decimals, "0").slice(0, max).replace(/0+$/, "");
  if (frac.length < 2) frac = frac.padEnd(2, "0");
  return `${neg ? "-" : ""}${whole.toLocaleString("en-US")}.${frac}`;
}

/** "1.5" → 15000000n (7 decimals). Returns null if not a valid positive amount. */
export function parseAmount(s: string, decimals = DECIMALS): bigint | null {
  const t = s.trim();
  if (!/^\d*(\.\d*)?$/.test(t) || t === "" || t === ".") return null;
  const [w, f = ""] = t.split(".");
  if (f.length > decimals) return null;
  const v = BigInt(w || "0") * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
  return v > 0n ? v : null;
}

export const txUrl = (h: string) => `${NETWORK.explorer}/tx/${h}`;
export const accountUrl = (a: string) => `${NETWORK.explorer}/${a.startsWith("C") ? "contract" : "account"}/${a}`;

/* ───────────── Earn ───────────── */

type EarnVenueConfig = {
  name: string; subtitle: string; asset: string; url: string; llamaSlug: string; logo: string;
  shareUnderlying: string; shareToken: string; shareSymbol: string;
};
type EarnDeployment = {
  batcher: string;
  usdcIssuer: string;
  usdcSac: string;
  cUsdc: string;
  depositAsset: string;
  cDeposit: string;
  shareUnderlying: string;
  cEarn: string;
  venues: {
    blend: EarnVenueConfig & { pool: string };
    defindex: EarnVenueConfig & { vault: string; strategy: string };
  };
};
/** Coffer Earn: private XLM batched directly into Blend and DeFindex on Stellar Testnet. */
export const EARN = (deployment as unknown as { earn: EarnDeployment }).earn;
export const EARN_SHARE_TOKENS: Record<"blend" | "defindex", TokenInfo> = {
  blend: {
    contract: EARN.venues.blend.shareToken,
    symbol: EARN.venues.blend.shareSymbol,
    name: "Blend Earn shares",
    underlying: EARN.venues.blend.shareUnderlying,
    underlyingSymbol: "BLEND",
    decimals: DECIMALS,
    factory: CONTRACTS.factory,
  },
  defindex: {
    contract: EARN.venues.defindex.shareToken,
    symbol: EARN.venues.defindex.shareSymbol,
    name: "DeFindex Earn shares",
    underlying: EARN.venues.defindex.shareUnderlying,
    underlyingSymbol: "DFX",
    decimals: DECIMALS,
    factory: CONTRACTS.factory,
  },
};
export const EARN_TOKENS: TokenInfo[] = [
  DEFAULT_TOKENS.find((t) => t.contract === EARN.cDeposit) ?? DEFAULT_TOKENS[0]!,
  EARN_SHARE_TOKENS.blend,
  EARN_SHARE_TOKENS.defindex,
];

/* ───────────── Borrow ───────────── */

type BorrowDeployment = {
  batcher: string;
  circleUsdcIssuer: string;
  circleUsdcSac: string;
  cCircleUsdc: string;
  blendUsdcIssuer: string;
  blendUsdcSac: string;
  cBlendUsdc: string;
  xlmSac: string;
  cXlm: string;
  legacyBlend?: { pool: string; oracle: string; before: number };
  venues: {
    blend: { name: string; subtitle: string; pool: string; oracle: string; url: string; llamaSlug: string; logo: string };
    xoxno: { name: string; subtitle: string; controller: string; pool: string; oracle: string; hubId: number; spokeId: number; url: string; llamaSlug: string; logo: string };
  };
};
/** Coffer Borrow: private collateralized borrowing on Blend Testnet v2.1 and XOXNO Lending Testnet. */
export const BORROW = (deployment as unknown as { borrow: BorrowDeployment }).borrow;
export const BORROW_XLM_TOKEN: TokenInfo = DEFAULT_TOKENS.find((t) => t.contract === BORROW.cXlm) ?? DEFAULT_TOKENS[0]!;
/** Circle Testnet USDC, used by XOXNO Lending (and by Blend loans opened before the v2.1 switch). */
export const BORROW_USDC_TOKEN: TokenInfo = {
  contract: BORROW.cCircleUsdc,
  symbol: "cUSDC",
  name: "Circle Testnet USDC",
  underlying: BORROW.circleUsdcSac,
  underlyingSymbol: "USDC",
  decimals: DECIMALS,
  factory: CONTRACTS.factory,
  issuer: BORROW.circleUsdcIssuer,
};
/** Blend's own Testnet USDC (issuer GATALTGT…), the USDC reserve of Blend's official Testnet v2.1 pool. Used by Blend Borrow. */
export const BORROW_BLEND_USDC_TOKEN: TokenInfo = {
  contract: BORROW.cBlendUsdc,
  symbol: "cUSDC",
  name: "Blend Testnet USDC",
  underlying: BORROW.blendUsdcSac,
  underlyingSymbol: "USDC",
  decimals: DECIMALS,
  factory: CONTRACTS.factory,
  issuer: BORROW.blendUsdcIssuer,
};
/** The confidential USDC a Borrow venue uses: Blend v2.1 uses Blend Testnet USDC, XOXNO Lending uses Circle Testnet USDC. */
export const borrowUsdcToken = (venue: "blend" | "xoxno", legacyBlend = false): TokenInfo =>
  venue === "blend" && !legacyBlend ? BORROW_BLEND_USDC_TOKEN : BORROW_USDC_TOKEN;
/** True for Blend loans opened before Coffer moved Blend Borrow to the v2.1 pool (they stay on Blend V2b with Circle USDC). */
export const isLegacyBlendLoan = (venue: string, createdAt: number) =>
  venue === "blend" && !!BORROW.legacyBlend && createdAt < BORROW.legacyBlend.before;
export const BORROW_TOKENS: TokenInfo[] = [BORROW_XLM_TOKEN, BORROW_USDC_TOKEN, BORROW_BLEND_USDC_TOKEN];
/** Both confidential USDC tokens used by Borrow: Circle Testnet USDC (XOXNO) and Blend Testnet USDC (Blend v2.1). */
export const BORROW_USDC_TOKENS: TokenInfo[] = [BORROW_USDC_TOKEN, BORROW_BLEND_USDC_TOKEN];
export const isBorrowUsdc = (contract: string) => BORROW_USDC_TOKENS.some((t) => t.contract === contract);

/** Public balance for one specific token. Several USDC assets share a symbol, so never match on the symbol alone.
 * The account API appends one entry with a null issuer per default token, read from that token's underlying contract.
 * Borrow USDC (Blend and Circle) is matched by its own issuer. */
export function publicBalanceFor<B extends { code: string; issuer: string | null; amount: string }>(balances: readonly B[] | undefined, t: TokenInfo): B | undefined {
  if (!balances) return undefined;
  if (isBorrowUsdc(t.contract)) return balances.find((b) => b.code === t.underlyingSymbol && b.issuer === t.issuer);
  return balances.find((b) => b.code === t.underlyingSymbol && !b.issuer);
}
