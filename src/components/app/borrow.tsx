"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BORROW_BLEND_USDC_TOKEN, BORROW_USDC_TOKEN, BORROW_XLM_TOKEN, borrowUsdcToken, fmtAmount, parseAmount, short, txUrl } from "@/lib/config";
import { addTrustline } from "@/lib/client/earn";
import {
  computeLoanMetrics, safeMaxLtvFor, XOXNO_MIN_COLLATERAL,
  type BorrowAsset, type BorrowHistoryPoint, type BorrowLoan, type BorrowVenue, type BorrowVenueStats,
} from "@/lib/borrow-core";
import {
  addCircleUsdcTrustline, fetchBorrow, openBorrowLoan, repayBorrowLoan, topUpBorrowLoan,
} from "@/lib/client/borrow";
import { friendlyError } from "@/lib/client/engine";
import { useAccountInfo, usePrivateView, useSession } from "@/lib/client/session";
import { AmountWell, LiveSteps, Modal, type LiveState } from "../kite/extra";
import { Icon } from "../kite/icons";
import { KiteSelect } from "../kite/select";
import { Badge, Button, Card, Empty, PageTitle, Pager, StatusNote, usePaged } from "../kite/ui";
import { TokenLogo } from "./token-ui";
import { RollingNumber, SlidingPill, useSlidingIndicator } from "../motion";
import { ConnectButton } from "./connect";

const fmtCompactUsd = (n: number | null | undefined) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n >= 1_000_000_000) return "$" + (n / 1_000_000_000).toFixed(2) + "B";
  if (n >= 1_000_000) return "$" + (n / 1_000_000).toFixed(2) + "M";
  if (n >= 1_000) return "$" + (n / 1_000).toFixed(1) + "K";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
};

const fmtUsd = (n: number | null | undefined, max = 2) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: max });
};

const fmtPrice = (n: number | null | undefined) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return "$" + n.toFixed(n < 1 ? 4 : 2);
};

const fmtPct = (n: number | null | undefined, d = 1) =>
  n === null || n === undefined || !Number.isFinite(n) ? "—" : n.toFixed(d) + "%";

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "2-digit" });

const toInput = (v: bigint) => (Number(v) / 1e7).toString();

/** XLM is always cXLM. USDC depends on the venue: Blend v2.1 uses Blend Testnet USDC, XOXNO uses Circle Testnet USDC. */
const tokenFor = (asset: BorrowAsset, venue: BorrowVenue, legacyBlend = false) =>
  asset === "USDC" ? borrowUsdcToken(venue, legacyBlend) : BORROW_XLM_TOKEN;
const usdcLabel = (venue: BorrowVenue, legacyBlend = false) => (venue === "blend" && !legacyBlend ? "Blend Testnet" : "Circle Testnet");
const loanTokenFor = (asset: BorrowAsset, loan: BorrowLoan) => tokenFor(asset, loan.venue, !!loan.legacyBlend);

function hfTone(hf: number): "green" | "amber" | "red" {
  if (hf >= 1.5) return "green";
  if (hf >= 1.2) return "amber";
  return "red";
}

function useBorrow(address: string | null) {
  return useQuery({ queryKey: ["borrow", address], queryFn: () => fetchBorrow(address), refetchInterval: 10_000 });
}

/* ───────────── Page ───────────── */

export function BorrowView({ subject }: { subject: string }) {
  const { signer, wallets, unlockToken, unlocking } = useSession();
  const { data } = useBorrow(subject);
  const [venueId, setVenueId] = useState<BorrowVenue>("blend");
  const venueRef = useSlidingIndicator<HTMLDivElement>([venueId]);
  const [collateralAsset, setCollateralAsset] = useState<BorrowAsset>("USDC");
  const [help, setHelp] = useState(false);
  const [shieldModal, setShieldModal] = useState<BorrowAsset | null>(null);
  const [detailTargetId, setDetailTargetId] = useState<string | null>(null);
  const [topUpTarget, setTopUpTarget] = useState<BorrowLoan | null>(null);
  const [repayTarget, setRepayTarget] = useState<BorrowLoan | null>(null);

  const debtAsset: BorrowAsset = collateralAsset === "USDC" ? "XLM" : "USDC";

  const unlocked = !!wallets[BORROW_XLM_TOKEN.contract] && !!wallets[BORROW_USDC_TOKEN.contract] && !!wallets[BORROW_BLEND_USDC_TOKEN.contract];
  const unlockBorrow = async () => {
    await unlockToken(BORROW_XLM_TOKEN.contract);
    await unlockToken(BORROW_USDC_TOKEN.contract);
    await unlockToken(BORROW_BLEND_USDC_TOKEN.contract);
  };
  useEffect(() => {
    if ((signer?.kind === "burner" || signer?.kind === "passkey") && !unlocked) void unlockBorrow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signer?.kind, unlocked]);

  const blend = data?.venues.blend;
  const xoxno = data?.venues.xoxno;
  const venue = venueId === "xoxno" ? xoxno : blend;
  const prices = data?.prices ?? { XLM: 0.114, USDC: 1.0 };
  const detailLoan = detailTargetId ? (data?.loans ?? []).find((l) => l.id === detailTargetId) ?? null : null;
  const colReserve = venue?.reserves[collateralAsset];
  const debtReserve = venue?.reserves[debtAsset];

  return (
    <div>
      <PageTitle actions={<Button size="sm" icon="info" onClick={() => setHelp(true)}>How it works</Button>}>Borrow</PageTitle>
      <p className="-mt-4 mb-6 max-w-[68ch] text-[14px] leading-6 text-muted">
        Supply encrypted collateral and borrow privately on Stellar Testnet. Coffer pools positions across Blend and XOXNO Lending so your personal collateral, loan size, and liquidation price stay hidden from the public ledger.
      </p>

      {/* Venue selector cards */}
      <div ref={venueRef} className="relative grid gap-3 sm:grid-cols-2">
        <SlidingPill className="rounded-3xl ring-2 ring-ink/25" />
        {(["blend", "xoxno"] as const).map((id) => {
          const v = id === "blend" ? blend : xoxno;
          const active = venueId === id;
          const label = id === "blend" ? "Blend" : "XOXNO Lending";
          const sub = id === "blend" ? "Testnet v2.1 Lending Pool" : "Testnet Spoke 2 (XLM & USDC)";
          const logo = id === "blend" ? "/brand/blend.webp" : "/brand/xoxno.svg";
          const xlmBr = v?.reserves.XLM.borrowAprPct;
          const usdcBr = v?.reserves.USDC.borrowAprPct;
          const maxLtv = v?.reserves.USDC.maxLtvPct;
          return (
            <div
              key={id}
              role="button"
              tabIndex={0}
              data-active={active ? "true" : undefined}
              aria-pressed={active}
              onClick={() => setVenueId(id)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setVenueId(id); } }}
              className={
                "press relative z-10 cursor-pointer rounded-3xl border p-4 transition-[transform,border-color,background-color] sm:p-5 " +
                (active
                  ? "border-transparent bg-well shadow-sm"
                  : "border-ink/10 bg-surface/60 hover:border-ink/25 hover:bg-card/80")
              }
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={logo} alt={label} className="h-10 w-10 shrink-0 rounded-full object-cover ring-1 ring-ink/10" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[16px] font-medium tracking-[-0.02em]">{v?.name ?? label}</span>
                      {active && <Badge tone="green">Selected</Badge>}
                    </div>
                    <div className="truncate text-[12px] text-muted">{v?.subtitle ?? sub}</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-muted">Stellar TVL</div>
                  <div className="text-[17px] font-medium tracking-[-0.03em] tabular-nums">{fmtCompactUsd(v?.protocolTvlUsd)}</div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink/[0.06] pt-3 text-[12px] text-muted">
                <span className="tabular-nums">
                  Borrow APR: XLM {fmtPct(xlmBr, 2)} · USDC {fmtPct(usdcBr, 2)} · Max LTV {fmtPct(maxLtv, 0)}
                </span>
                {v && (
                  <div className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
                    <a href={v.contractUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline decoration-ink/25 underline-offset-4 hover:text-ink">
                      {short(v.contract, 4)}
                      <Icon name="external" size={12} />
                    </a>
                    <a href={v.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline decoration-ink/25 underline-offset-4 hover:text-ink">
                      Site
                      <Icon name="external" size={12} />
                    </a>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Reserve metrics strip */}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={`${debtAsset} Borrow APR`} value={fmtPct(debtReserve?.borrowAprPct, 2)} sub={`Supply ${fmtPct(colReserve?.supplyAprPct, 2)} on ${collateralAsset}`} />
        <Stat label="Max LTV" value={fmtPct(colReserve?.maxLtvPct, 1)} sub={`Liquidation at ${fmtPct(colReserve?.liquidationThresholdPct, 1)}`} />
        <Stat label="XLM Oracle Price" value={fmtPrice(prices.XLM)} sub={`USDC ${fmtPrice(prices.USDC)}`} />
        <Stat
          label={`${debtAsset} Available`}
          value={debtReserve ? `${Math.round(debtReserve.availableLiquidity).toLocaleString("en-US")} ${debtAsset}` : "—"}
          sub={debtReserve ? `${fmtPct(debtReserve.utilizationPct, 1)} utilized` : "Testnet pool"}
        />
      </div>

      {/* 90-day TVL chart */}
      <div className="mt-5">
        <TvlChart venue={venue} />
      </div>

      {/* Open private loan form */}
      <div className="mt-5">
        {signer && !unlocked ? (
          <Card className="p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-[18px] tracking-[-0.03em]">Unlock private balances to borrow</h2>
                <p className="mt-1 text-[14px] text-muted">Unlock your encrypted cUSDC and cXLM balances so you can post collateral and receive borrowed funds privately.</p>
              </div>
              <Button variant="primary" icon="key" onClick={() => void unlockBorrow()} disabled={unlocking}>
                {unlocking ? "Unlocking…" : "Unlock Borrow balances"}
              </Button>
            </div>
          </Card>
        ) : (
          <OpenLoanCard
            subject={subject}
            venue={venue}
            venueId={venueId}
            collateralAsset={collateralAsset}
            setCollateralAsset={setCollateralAsset}
            debtAsset={debtAsset}
            prices={prices}
            onOpenShield={(a) => setShieldModal(a)}
          />
        )}
      </div>

      {/* Active Loans table (slim full-width rows, paginated 8/page) */}
      <div className="mt-6">
        <LoansSection
          loans={data?.loans ?? []}
          xlmPriceUsd={prices.XLM}
          onSelect={(l) => setDetailTargetId(l.id)}
          onTopUp={(l) => setTopUpTarget(l)}
          onRepay={(l) => setRepayTarget(l)}
        />
      </div>

      {/* Modals */}
      <Modal open={help} onOpenChange={setHelp} title="How private borrowing works">
        <div className="space-y-3 text-[14px] leading-6 text-ink/75">
          <p>
            <strong className="text-ink">1. Shield collateral:</strong> Wrap public Testnet USDC or XLM into confidential <span className="font-mono text-[13px]">cUSDC</span> or <span className="font-mono text-[13px]">cXLM</span>.
          </p>
          <p>
            <strong className="text-ink">2. Open a private loan:</strong> Choose Blend or XOXNO Lending, post encrypted collateral, and set a safe borrow amount. Coffer shows your exact LTV, health factor, and liquidation price before you confirm.
          </p>
          <p>
            <strong className="text-ink">3. Pooled settlement:</strong> Coffer batches collateral and borrows into the lending pool under a shared vault, then sends the borrowed tokens back to your shielded wallet. The public ledger never links your wallet to your LTV or liquidation price.
          </p>
          <p>
            <strong className="text-ink">4. Top up or repay anytime:</strong> Add more encrypted collateral with one click to lower your LTV and move your liquidation price further away, or repay to unlock your collateral back into your private wallet.
          </p>
        </div>
      </Modal>

      {shieldModal && (
        <ShieldHelperModal
          asset={shieldModal}
          venue={venueId}
          subject={subject}
          onClose={() => setShieldModal(null)}
        />
      )}

      {detailLoan && (
        <LoanDetailModal
          loan={detailLoan}
          xlmPriceUsd={prices.XLM}
          onClose={() => setDetailTargetId(null)}
          onTopUp={() => { const t = detailLoan; setDetailTargetId(null); setTopUpTarget(t); }}
          onRepay={() => { const t = detailLoan; setDetailTargetId(null); setRepayTarget(t); }}
        />
      )}

      {topUpTarget && venue && (
        <TopUpModal
          loan={topUpTarget}
          venue={data?.venues[topUpTarget.venue] ?? venue}
          prices={prices}
          subject={subject}
          onClose={() => setTopUpTarget(null)}
        />
      )}

      {repayTarget && (
        <RepayModal
          loan={repayTarget}
          subject={subject}
          onClose={() => setRepayTarget(null)}
        />
      )}
    </div>
  );
}

/* ───────────── Open Loan Form ───────────── */

function OpenLoanCard({
  subject, venue, venueId, collateralAsset, setCollateralAsset, debtAsset, prices, onOpenShield,
}: {
  subject: string;
  venue: BorrowVenueStats | undefined;
  venueId: BorrowVenue;
  collateralAsset: BorrowAsset;
  setCollateralAsset: (a: BorrowAsset) => void;
  debtAsset: BorrowAsset;
  prices: { XLM: number; USDC: number };
  onOpenShield: (a: BorrowAsset) => void;
}) {
  const qc = useQueryClient();
  const { signer, wallets } = useSession();
  const colToken = tokenFor(collateralAsset, venueId);
  const debtToken = tokenFor(debtAsset, venueId);
  const colWallet = wallets[colToken.contract];
  const debtWallet = wallets[debtToken.contract];
  const colView = usePrivateView(colToken.contract);
  const debtView = usePrivateView(debtToken.contract);
  const colSpendable = colView.data?.spendable ?? 0n;
  const colPending = colView.data?.pending ?? 0n;

  const [colText, setColText] = useState("");
  const [debtText, setDebtText] = useState("");
  const [preset, setPreset] = useState<number | null>(null);
  const presetRef = useSlidingIndicator<HTMLDivElement>([preset]);
  const [phase, setPhase] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const colReserve = venue?.reserves[collateralAsset];
  const debtReserve = venue?.reserves[debtAsset];
  const colStroops = parseAmount(colText) ?? 0n;
  const debtStroops = parseAmount(debtText) ?? 0n;
  const colNum = Number(colStroops) / 1e7;
  const debtNum = Number(debtStroops) / 1e7;

  const safeMaxLtv = colReserve && debtReserve ? safeMaxLtvFor(venueId, colReserve, debtReserve) : 65;

  const preview = useMemo(() => {
    if (!colReserve || !debtReserve) return null;
    return computeLoanMetrics({
      venue: venueId,
      collateralAsset,
      debtAsset,
      collateralAmount: colNum,
      debtAmount: debtNum,
      xlmPriceUsd: prices.XLM,
      usdcPriceUsd: prices.USDC,
      colReserve,
      debtReserve,
    });
  }, [venueId, collateralAsset, debtAsset, colNum, debtNum, prices.XLM, prices.USDC, colReserve, debtReserve]);

  const maxBorrowNum = useMemo(() => {
    if (colNum <= 0) return 0;
    const colUsd = colNum * (collateralAsset === "XLM" ? prices.XLM : prices.USDC);
    const maxDebtUsd = colUsd * (safeMaxLtv / 100);
    const pDebt = debtAsset === "XLM" ? prices.XLM : prices.USDC;
    return pDebt > 0 ? maxDebtUsd / pDebt : 0;
  }, [colNum, collateralAsset, debtAsset, prices.XLM, prices.USDC, safeMaxLtv]);

  const setLtvPreset = (fractionOfSafe: number) => {
    if (maxBorrowNum <= 0) return;
    const val = maxBorrowNum * fractionOfSafe;
    setDebtText(val.toFixed(4).replace(/\.?0+$/, ""));
    setPreset(fractionOfSafe);
  };

  const xoxnoMin = venueId === "xoxno" ? XOXNO_MIN_COLLATERAL[collateralAsset] : null;
  const belowXoxnoMin = xoxnoMin !== null && colStroops < BigInt(xoxnoMin) * 10_000_000n;

  const canSubmit =
    !belowXoxnoMin &&
    !!signer &&
    !!colWallet &&
    !!debtWallet &&
    colStroops > 0n &&
    debtStroops > 0n &&
    colStroops <= colSpendable &&
    (preview?.ltvPct ?? 0) <= safeMaxLtv + 0.1 &&
    !phase;

  const submit = async () => {
    if (!signer || !colWallet || !debtWallet || !canSubmit) return;
    setErr(null);
    setOk(null);
    try {
      if (!debtView.data?.registered) {
        setPhase(`Setting up ${debtToken.symbol} to receive your loan…`);
        await debtWallet.register();
      }
      await openBorrowLoan({
        signer,
        collateralWallet: colWallet,
        debtWallet,
        venue: venueId,
        collateralAsset,
        debtAsset,
        collateralAmount: colStroops,
        debtAmount: debtStroops,
        onPhase: setPhase,
      });
      setColText("");
      setDebtText(""); setPreset(null);
      setOk("Private loan submitted. Your borrowed tokens will arrive in your shielded wallet once settled.");
      await qc.invalidateQueries({ queryKey: ["borrow", subject] });
      await qc.invalidateQueries({ queryKey: ["private"] });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setPhase(null);
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] tracking-[-0.03em]">Open a private loan</h2>
          <p className="mt-0.5 text-[13px] text-muted">
            Post encrypted collateral on {venue?.name ?? "Blend"} and borrow directly into your private wallet.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" icon="shield" onClick={() => onOpenShield(collateralAsset)}>
            Shield {collateralAsset}
          </Button>
          {collateralAsset === "USDC" && venueId === "blend" && (
            <button
              type="button"
              onClick={() => onOpenShield("USDC")}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full bg-well px-3 text-[13px] text-ink/75 transition-colors hover:text-ink"
            >
              <Icon name="faucet" size={14} />
              Get Blend USDC
            </button>
          )}
          {collateralAsset === "USDC" && venueId !== "blend" && (
            <a
              href="https://faucet.circle.com"
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-well px-3 text-[13px] text-ink/75 transition-colors hover:text-ink"
            >
              <Icon name="faucet" size={14} />
              Circle USDC faucet
              <Icon name="external" size={12} />
            </a>
          )}
        </div>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-12">
        {/* Inputs */}
        <div className="space-y-4 lg:col-span-7">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-[13px] text-muted">Collateral asset</span>
              <KiteSelect
                value={collateralAsset}
                onChange={(v) => {
                  setCollateralAsset(v as BorrowAsset);
                  setColText("");
                  setDebtText(""); setPreset(null);
                }}
                label="Collateral asset"
                className="w-full"
                options={[
                  {
                    value: "USDC",
                    label: (
                      <span className="flex items-center gap-2">
                        <TokenLogo symbol="cUSDC" size={20} />
                        <span>cUSDC</span>
                        <span className="text-[12px] text-muted">{usdcLabel(venueId)}</span>
                      </span>
                    ),
                  },
                  {
                    value: "XLM",
                    label: (
                      <span className="flex items-center gap-2">
                        <TokenLogo symbol="cXLM" size={20} />
                        <span>cXLM</span>
                        <span className="text-[12px] text-muted">Stellar</span>
                      </span>
                    ),
                  },
                ]}
              />
            </div>
            <div>
              <span className="mb-1.5 block text-[13px] text-muted">Borrow asset</span>
              <KiteSelect
                value={debtAsset}
                onChange={(v) => {
                  const nextCol: BorrowAsset = v === "XLM" ? "USDC" : "XLM";
                  setCollateralAsset(nextCol);
                  setColText("");
                  setDebtText(""); setPreset(null);
                }}
                label="Borrow asset"
                className="w-full"
                options={[
                  {
                    value: "XLM",
                    label: (
                      <span className="flex items-center gap-2">
                        <TokenLogo symbol="cXLM" size={20} />
                        <span>cXLM</span>
                        <span className="text-[12px] text-muted">Stellar</span>
                      </span>
                    ),
                  },
                  {
                    value: "USDC",
                    label: (
                      <span className="flex items-center gap-2">
                        <TokenLogo symbol="cUSDC" size={20} />
                        <span>cUSDC</span>
                        <span className="text-[12px] text-muted">{usdcLabel(venueId)}</span>
                      </span>
                    ),
                  },
                ]}
              />
            </div>
          </div>

          <AmountWell
            label={`Collateral (${colToken.symbol})`}
            value={colText}
            onChange={setColText}
            max={colSpendable > 0n ? () => setColText(toInput(colSpendable)) : undefined}
            suffix={
              <span className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-[13px] ring-1 ring-inset ring-ink/[0.06]">
                <TokenLogo symbol={colToken.symbol} size={18} />
                {colToken.symbol}
              </span>
            }
            hint={
              <span>
                Available: <strong className="text-ink tabular-nums">{fmtAmount(colSpendable)} {colToken.symbol}</strong>
                {colPending > 0n && <span className="ml-2 text-muted">({fmtAmount(colPending)} pending)</span>}
                {colSpendable === 0n && (
                  <button type="button" onClick={() => onOpenShield(collateralAsset)} className="ml-2 cursor-pointer text-ink underline decoration-ink/30 underline-offset-4">
                    Shield {collateralAsset} first
                  </button>
                )}
              </span>
            }
          />
          {xoxnoMin !== null && (
            <p className={`-mt-2 text-[13px] ${colStroops > 0n && belowXoxnoMin ? "text-ink" : "text-muted"}`}>
              Minimum collateral on XOXNO Lending: {xoxnoMin} c{collateralAsset}.
            </p>
          )}

          <AmountWell
            label={`Borrow (${debtToken.symbol})`}
            value={debtText}
            onChange={(v) => {
              setDebtText(v);
              setPreset(null);
            }}
            suffix={
              <span className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-[13px] ring-1 ring-inset ring-ink/[0.06]">
                <TokenLogo symbol={debtToken.symbol} size={18} />
                {debtToken.symbol}
              </span>
            }
            hint={
              maxBorrowNum > 0
                ? `Safe max: ${maxBorrowNum.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${debtToken.symbol} (${safeMaxLtv.toFixed(0)}% LTV)`
                : "Enter collateral above to calculate your safe borrow limit"
            }
          />

          {/* LTV preset pills */}
          <div ref={presetRef} className="relative flex flex-wrap items-center gap-2">
            <SlidingPill className="rounded-full bg-ink" />
            <span className="text-[12px] text-muted">Borrow target:</span>
            {[
              { label: "25% safe", f: 0.25 },
              { label: "50% balanced", f: 0.5 },
              { label: "70% higher", f: 0.7 },
              { label: "Max safe", f: 0.98 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                disabled={maxBorrowNum <= 0}
                data-active={preset === p.f ? "true" : undefined}
                aria-pressed={preset === p.f}
                onClick={() => setLtvPreset(p.f)}
                className={`press relative z-10 cursor-pointer rounded-full px-3 py-1 text-[12px] transition-[transform,background-color,color] disabled:cursor-not-allowed disabled:opacity-40 ${
                  preset === p.f ? "text-on-ink" : "bg-well text-ink/75 hover:bg-well-2"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {err && <StatusNote tone="err">{err}</StatusNote>}
          {ok && <StatusNote tone="ok">{ok}</StatusNote>}
          {signer && colStroops > colSpendable && colStroops > 0n && (
            <StatusNote tone="warn">Collateral exceeds your spendable {colToken.symbol} balance.</StatusNote>
          )}
          {preview && preview.ltvPct > safeMaxLtv + 0.1 && (
            <StatusNote tone="warn">
              LTV ({preview.ltvPct.toFixed(1)}%) is above the safe opening limit ({safeMaxLtv.toFixed(1)}%). Lower the borrow amount or add more collateral.
            </StatusNote>
          )}

          <div className="pt-1">
            {!signer ? (
              <ConnectButton variant="primary" size="lg" />
            ) : (
            <Button variant="primary" size="lg" icon="lock" onClick={() => void submit()} disabled={!canSubmit}>
              {phase ?? `Open private loan on ${venue?.name ?? "Blend"}`}
            </Button>
            )}
          </div>
        </div>

        {/* Live Risk Preview */}
        <div className="rounded-3xl bg-well/70 p-5 ring-1 ring-inset ring-ink/[0.06] lg:col-span-5">
          <div className="flex items-center justify-between">
            <span className="text-[13px] font-medium text-ink">Loan safety preview</span>
            {preview && debtNum > 0 ? (
              <Badge tone={hfTone(preview.healthFactor)}>
                HF <RollingNumber value={preview.healthFactor > 99 ? "∞" : preview.healthFactor.toFixed(2)} />
              </Badge>
            ) : (
              <Badge tone="neutral">Enter amounts</Badge>
            )}
          </div>

          <dl className="mt-4 space-y-3 text-[13px]">
            <div className="flex items-center justify-between">
              <dt className="text-muted">Collateral value</dt>
              <dd className="font-medium tabular-nums"><RollingNumber value={fmtUsd(preview?.collateralUsd ?? 0)} /></dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Borrow value</dt>
              <dd className="font-medium tabular-nums"><RollingNumber value={fmtUsd(preview?.debtUsd ?? 0)} /></dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">Loan-to-Value (LTV)</dt>
              <dd className="font-medium tabular-nums">
                <RollingNumber value={fmtPct(preview?.ltvPct ?? 0, 1)} /> <span className="text-muted">/ {safeMaxLtv.toFixed(0)}%</span>
              </dd>
            </div>

            {/* LTV meter */}
            <div className="h-2 overflow-hidden rounded-full bg-ink/[0.08]">
              <div
                className={
                  "h-full rounded-full transition-all " +
                  ((preview?.ltvPct ?? 0) > safeMaxLtv
                    ? "bg-[#d33]"
                    : (preview?.ltvPct ?? 0) > safeMaxLtv * 0.75
                      ? "bg-[#ffb020]"
                      : "bg-[#05a800]")
                }
                style={{ width: `${Math.min(100, preview?.ltvPct ?? 0)}%` }}
              />
            </div>

            <div className="rounded-2xl bg-surface p-3.5 ring-1 ring-inset ring-ink/[0.06]">
              <div className="text-[11px] text-muted">Liquidation price (XLM)</div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-[20px] font-medium tracking-[-0.03em] tabular-nums">
                  <RollingNumber value={preview?.liquidationPriceUsd ? fmtPrice(preview.liquidationPriceUsd) : "—"} />
                </span>
                {preview?.liquidationPriceUsd && preview.liquidationDirection && (
                  <span className="text-[12px] text-muted">
                    if XLM {preview.liquidationDirection === "above" ? "rises above" : "falls below"}
                  </span>
                )}
              </div>
              <div className="mt-1 text-[11px] text-muted tabular-nums">
                Current XLM price: {fmtPrice(prices.XLM)}
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <dt className="text-muted">Est. Borrow APR</dt>
              <dd className="tabular-nums">{fmtPct(debtReserve?.borrowAprPct, 2)}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted">On-chain privacy</dt>
              <dd className="text-[#05a800]">Pooled · LTV hidden</dd>
            </div>
          </dl>
        </div>
      </div>
    </Card>
  );
}

/* ───────────── Active Loans (Slim full-width rows, 8/page) ───────────── */

function LoansSection({
  loans, xlmPriceUsd, onSelect, onTopUp, onRepay,
}: {
  loans: BorrowLoan[];
  xlmPriceUsd: number;
  onSelect: (l: BorrowLoan) => void;
  onTopUp: (l: BorrowLoan) => void;
  onRepay: (l: BorrowLoan) => void;
}) {
  const { rows: items, page, pages, total, size, setPage } = usePaged(loans, 8);

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[18px] tracking-[-0.03em]">Your private loans</h2>
          <p className="mt-0.5 text-[13px] text-muted">
            Live LTV, health factor, and liquidation prices ({fmtPrice(xlmPriceUsd)} / XLM). Click any loan row to view live settlement progress and transaction links.
          </p>
        </div>
        <Badge tone="neutral">{loans.length} {loans.length === 1 ? "loan" : "loans"}</Badge>
      </div>

      {loans.length === 0 ? (
        <div className="mt-4">
          <Empty
            title="No private loans yet"
            text="Post encrypted cUSDC or cXLM collateral above to open your first private loan on Blend or XOXNO Lending."
          />
        </div>
      ) : (
        <>
          <div className="@container mt-4">
            <div className="divide-y divide-ink/[0.06]">
              {/* Header (wide card only; narrow cards show inline labels) */}
              <div className={`hidden items-center gap-x-3 px-2 pb-2.5 text-[12px] text-muted @min-[900px]:grid @min-[900px]:grid-cols-[minmax(0,1.2fr)_minmax(0,2.3fr)_minmax(0,0.55fr)_minmax(0,0.6fr)_minmax(0,1.05fr)_minmax(0,0.85fr)_auto]`}>
                <div>Venue & Pair</div>
                <div>Collateral → Debt</div>
                <div className="text-right">LTV</div>
                <div className="text-right">Health</div>
                <div className="text-right">Liquidation price</div>
                <div className="text-center">Status</div>
                <div className="min-w-[132px] text-right">Actions</div>
              </div>

              {items.map((l) => {
                const isClosed = l.status === "closed" || l.status === "rejected";
                const logo = l.venue === "xoxno" ? "/brand/xoxno.svg" : "/brand/blend.webp";
                const venueLabel = l.venue === "xoxno" ? "XOXNO" : "Blend";
                return (
                  <div
                    key={l.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect(l)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(l); } }}
                    className={`grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-2xl px-2 py-3 text-[13px] transition-colors hover:bg-well/65 @min-[900px]:grid-cols-[minmax(0,1.2fr)_minmax(0,2.3fr)_minmax(0,0.55fr)_minmax(0,0.6fr)_minmax(0,1.05fr)_minmax(0,0.85fr)_auto] @min-[900px]:gap-y-0`}
                  >
                    <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-2.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={logo} alt={venueLabel} className="h-7 w-7 shrink-0 rounded-full object-cover ring-1 ring-ink/10" />
                      <div className="min-w-0">
                        <div className="truncate font-medium">{venueLabel}</div>
                        <div className="truncate text-[11px] text-muted">c{l.collateralAsset} → c{l.debtAsset}</div>
                      </div>
                    </div>

                    <div className="col-span-2 col-start-1 row-start-2 min-w-0 tabular-nums @min-[900px]:col-span-1 @min-[900px]:col-start-2 @min-[900px]:row-start-1">
                      <div className="font-medium">
                        {fmtAmount(BigInt(l.collateralAmount))} c{l.collateralAsset}
                        <span className="mx-1.5 text-muted">→</span>
                        {fmtAmount(BigInt(l.debtAmount))} c{l.debtAsset}
                      </div>
                      <div className="text-[11px] text-muted">
                        {fmtUsd(l.collateralUsd)} col · {fmtUsd(l.debtUsd)} debt · {fmtPct(l.borrowAprPct, 2)} APR
                      </div>
                    </div>

                    <div className="col-span-2 col-start-1 row-start-3 flex min-w-0 flex-wrap items-center gap-x-5 gap-y-1.5 @min-[900px]:contents">
                      <div className="flex min-w-0 items-center gap-1.5 tabular-nums @min-[900px]:col-start-3 @min-[900px]:row-start-1 @min-[900px]:justify-end">
                        <span className="text-[11px] text-muted @min-[900px]:hidden">LTV</span>
                        <span className="font-medium">{fmtPct(l.ltvPct, 1)}</span>
                      </div>

                      <div className="flex min-w-0 items-center gap-1.5 @min-[900px]:col-start-4 @min-[900px]:row-start-1 @min-[900px]:justify-end">
                        <span className="text-[11px] text-muted @min-[900px]:hidden">Health</span>
                        <Badge tone={isClosed ? "neutral" : hfTone(l.healthFactor)}>
                          {l.healthFactor > 99 ? "∞" : l.healthFactor.toFixed(2)}
                        </Badge>
                      </div>

                      <div className="flex min-w-0 items-center gap-1.5 tabular-nums @min-[900px]:col-start-5 @min-[900px]:row-start-1 @min-[900px]:block @min-[900px]:text-right">
                        <span className="text-[11px] text-muted @min-[900px]:hidden">Liq. price</span>
                        <div>
                          <div className="font-medium text-ink">
                            {l.liquidationPriceUsd ? fmtPrice(l.liquidationPriceUsd) : "—"}
                          </div>
                          {l.liquidationDirection && (
                            <div className="text-[11px] text-muted">
                              XLM {l.liquidationDirection === "above" ? "above" : "below"}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="col-start-2 row-start-2 flex justify-end @min-[900px]:col-start-6 @min-[900px]:row-start-1 @min-[900px]:justify-center">
                      <Badge
                        tone={
                          l.status === "active"
                            ? "green"
                            : l.status === "pending" || l.status === "repaying"
                              ? "amber"
                              : l.status === "rejected"
                                ? "red"
                                : "neutral"
                        }
                      >
                        {l.status === "pending" ? "Batching" : l.status === "repaying" ? "Repaying" : l.status}
                      </Badge>
                    </div>

                    <div className="col-start-2 row-start-1 flex items-center justify-end gap-1.5 @min-[900px]:col-start-7 @min-[900px]:min-w-[132px]" onClick={(e) => e.stopPropagation()}>
                      {!isClosed ? (
                        <>
                          <Button size="sm" onClick={() => onTopUp(l)}>Top up</Button>
                          <Button size="sm" variant="primary" onClick={() => onRepay(l)}>Repay</Button>
                        </>
                      ) : (
                        <a
                          href={txUrl(l.payoutTx ?? l.openTx)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[12px] text-muted underline decoration-ink/25 underline-offset-4 hover:text-ink"
                        >
                          Receipt <Icon name="external" size={12} />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          {pages > 1 && <Pager page={page} pages={pages} total={total} size={size} setPage={setPage} label="loans" />}
        </>
      )}
    </Card>
  );
}

/* ───────────── Loan Progress & Details Modal ───────────── */

function LoanDetailModal({
  loan, xlmPriceUsd, onClose, onTopUp, onRepay,
}: {
  loan: BorrowLoan;
  xlmPriceUsd: number;
  onClose: () => void;
  onTopUp: () => void;
  onRepay: () => void;
}) {
  const qc = useQueryClient();
  const { wallets, unlockToken } = useSession();
  const [regBusy, setRegBusy] = useState(false);
  const [regMsg, setRegMsg] = useState<string | null>(null);
  const debtTok = loanTokenFor(loan.debtAsset, loan);
  const debtView = usePrivateView(debtTok.contract);
  const needsDebtSetup = loan.status === "pending" && debtView.data && !debtView.data.registered;
  const setupDebtToken = async () => {
    setRegBusy(true);
    setRegMsg(null);
    try {
      const w = wallets[debtTok.contract] ?? (await unlockToken(debtTok.contract));
      if (w) {
        await w.register();
        setRegMsg(`${debtTok.symbol} is now set up! Your encrypted loan will be delivered automatically in ~10 seconds.`);
        await qc.invalidateQueries({ queryKey: ["private"] });
        await qc.invalidateQueries({ queryKey: ["borrow"] });
      }
    } catch (e) {
      setRegMsg(friendlyError(e));
    } finally {
      setRegBusy(false);
    }
  };
  const venueLabel = loan.venue === "xoxno" ? "XOXNO Lending" : loan.legacyBlend ? "Blend Testnet V2b" : "Blend Testnet v2.1";
  const isClosed = loan.status === "closed" || loan.status === "rejected";
  const openEv = loan.events.find((e) => e.kind === "open");

  const step1State: LiveState = loan.openTx ? "done" : "now";
  const step2State: LiveState =
    loan.status === "rejected"
      ? "fail"
      : loan.settleTx
        ? "done"
        : loan.status === "pending"
          ? "now"
          : "done";
  const step3State: LiveState =
    loan.status === "rejected"
      ? "wait"
      : loan.payoutTx
        ? "done"
        : loan.settleTx
          ? "now"
          : "wait";

  const txLink = (hash: string, label: string) => (
    <a
      href={txUrl(hash)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 font-mono text-[11px] text-ink/75 underline decoration-ink/25 underline-offset-4 hover:text-ink"
    >
      {label} ({short(hash, 5)}) <Icon name="external" size={11} />
    </a>
  );

  const steps: { label: string; state: LiveState; detail?: React.ReactNode }[] = [
    {
      label: "1. Encrypted collateral sent",
      state: step1State,
      detail: loan.openTx ? txLink(loan.openTx, "Collateral tx") : "Waiting for transfer",
    },
    {
      label: `2. Batching & venue execution on ${venueLabel}`,
      state: step2State,
      detail: loan.settleTx
        ? txLink(loan.settleTx, "Venue tx")
        : (openEv?.note || loan.note || "Batcher verifying transfer and settling on-chain…"),
    },
    {
      label: `3. Encrypted ${loan.debtAsset === "USDC" ? "cUSDC" : "cXLM"} loan delivered to your balance`,
      state: step3State,
      detail: loan.payoutTx
        ? txLink(loan.payoutTx, "Payout tx")
        : loan.settleTx
          ? "Shielding borrowed tokens to your private wallet…"
          : "Pending venue settlement",
    },
  ];

  const fmtTime = (ms: number) =>
    new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  return (
    <Modal open onOpenChange={(o) => { if (!o) onClose(); }} title={`Loan details · ${loan.venue === "xoxno" ? "XOXNO" : "Blend"}`} wide>
      <div className="space-y-5">
        {/* Progress timeline */}
        <div className="rounded-2xl bg-well/60 p-4 ring-1 ring-inset ring-ink/[0.06]">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium">Settlement progress</span>
            <Badge
              tone={
                loan.status === "active"
                  ? "green"
                  : loan.status === "pending" || loan.status === "repaying"
                    ? "amber"
                    : loan.status === "rejected"
                      ? "red"
                      : "neutral"
              }
            >
              {loan.status === "pending" ? "Batching" : loan.status === "repaying" ? "Repaying" : loan.status}
            </Badge>
          </div>
          <LiveSteps steps={steps} />
          {needsDebtSetup && (
            <div className="mt-3 rounded-xl bg-surface p-3 ring-1 ring-inset ring-ink/[0.08]">
              <div className="text-[12px] text-ink">Set up your private <strong className="font-medium">{debtTok.symbol}</strong> balance so Coffer can deliver your encrypted loan.</div>
              <Button size="sm" variant="primary" icon="shield" className="mt-2" disabled={regBusy} onClick={() => void setupDebtToken()}>
                {regBusy ? `Setting up ${debtTok.symbol}…` : `Set up ${debtTok.symbol} now`}
              </Button>
            </div>
          )}
          {regMsg && <StatusNote tone="ok" className="mt-2">{regMsg}</StatusNote>}
        </div>

        {/* Position summary */}
        <div className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-3">
          <div className="rounded-2xl bg-surface p-3 ring-1 ring-inset ring-ink/[0.06]">
            <div className="text-[11px] text-muted">Collateral</div>
            <div className="mt-0.5 font-medium tabular-nums">{fmtAmount(BigInt(loan.collateralAmount))} c{loan.collateralAsset}</div>
            <div className="text-[11px] text-muted tabular-nums">{fmtUsd(loan.collateralUsd)}</div>
          </div>
          <div className="rounded-2xl bg-surface p-3 ring-1 ring-inset ring-ink/[0.06]">
            <div className="text-[11px] text-muted">Debt</div>
            <div className="mt-0.5 font-medium tabular-nums">{fmtAmount(BigInt(loan.debtAmount))} c{loan.debtAsset}</div>
            <div className="text-[11px] text-muted tabular-nums">{fmtUsd(loan.debtUsd)} · {fmtPct(loan.borrowAprPct, 2)} APR</div>
          </div>
          <div className="rounded-2xl bg-surface p-3 ring-1 ring-inset ring-ink/[0.06]">
            <div className="text-[11px] text-muted">LTV & Health</div>
            <div className="mt-0.5 flex items-center gap-1.5 font-medium tabular-nums">
              {fmtPct(loan.ltvPct, 1)}
              <Badge tone={isClosed ? "neutral" : hfTone(loan.healthFactor)}>
                HF {loan.healthFactor > 99 ? "∞" : loan.healthFactor.toFixed(2)}
              </Badge>
            </div>
            <div className="text-[11px] text-muted tabular-nums">Max {fmtPct(loan.maxLtvPct, 1)}</div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface px-4 py-3 text-[13px] ring-1 ring-inset ring-ink/[0.06]">
          <div>
            <div className="text-[11px] text-muted">Liquidation price (XLM)</div>
            <div className="font-medium tabular-nums">
              {loan.liquidationPriceUsd ? fmtPrice(loan.liquidationPriceUsd) : "—"}{" "}
              {loan.liquidationDirection && (
                <span className="font-normal text-muted">
                  (if XLM {loan.liquidationDirection === "above" ? "rises above" : "falls below"})
                </span>
              )}
            </div>
          </div>
          <div className="text-right text-[12px] text-muted tabular-nums">
            Live XLM: {fmtPrice(xlmPriceUsd)}
          </div>
        </div>

        {/* Event log */}
        <div>
          <div className="mb-2 text-[13px] font-medium">Event log</div>
          <div className="divide-y divide-ink/[0.06] rounded-2xl bg-surface ring-1 ring-inset ring-ink/[0.06]">
            {loan.events.length === 0 ? (
              <div className="px-4 py-3 text-[12px] text-muted">No events recorded yet.</div>
            ) : (
              loan.events.map((ev) => {
                const sym = ev.kind === "repay" ? `c${loan.debtAsset}` : `c${loan.collateralAsset}`;
                const evLabel = ev.kind === "open" ? "Open loan" : ev.kind === "topup" ? "Collateral top-up" : "Repayment";
                return (
                  <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[12px]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-ink">{evLabel}</span>
                        <Badge tone={ev.status === "settled" ? "green" : ev.status === "rejected" ? "red" : "amber"}>
                          {ev.status}
                        </Badge>
                      </div>
                      <div className="mt-0.5 text-muted tabular-nums">
                        {fmtAmount(BigInt(ev.amount))} {sym} · {fmtTime(ev.createdAt)}
                      </div>
                      {ev.note && <div className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400">{ev.note}</div>}
                    </div>
                    <div className="flex items-center gap-2">
                      {txLink(ev.txHash, "Tx")}
                      {ev.settleTx && ev.settleTx !== ev.txHash && txLink(ev.settleTx, "Settle")}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {!isClosed && (
            <>
              <Button size="sm" onClick={onTopUp}>Top up collateral</Button>
              <Button size="sm" variant="primary" onClick={onRepay}>Repay loan</Button>
            </>
          )}
          <Button size="sm" onClick={onClose}>Close</Button>
        </div>
      </div>
    </Modal>
  );
}

/* ───────────── Encrypted Collateral Top-Up Modal ───────────── */

function TopUpModal({
  loan, venue, prices, subject, onClose,
}: {
  loan: BorrowLoan;
  venue: BorrowVenueStats;
  prices: { XLM: number; USDC: number };
  subject: string;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { signer, wallets } = useSession();
  const colToken = loanTokenFor(loan.collateralAsset, loan);
  const colWallet = wallets[colToken.contract];
  const colView = usePrivateView(colToken.contract);
  const spendable = colView.data?.spendable ?? 0n;

  const [amountText, setAmountText] = useState("");
  const [phase, setPhase] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const addStroops = parseAmount(amountText) ?? 0n;
  const newColNum = Number(BigInt(loan.collateralAmount) + addStroops) / 1e7;
  const debtNum = Number(BigInt(loan.debtAmount)) / 1e7;

  const nextMetrics = useMemo(() => {
    return computeLoanMetrics({
      venue: loan.venue,
      collateralAsset: loan.collateralAsset,
      debtAsset: loan.debtAsset,
      collateralAmount: newColNum,
      debtAmount: debtNum,
      xlmPriceUsd: prices.XLM,
      usdcPriceUsd: prices.USDC,
      colReserve: venue.reserves[loan.collateralAsset],
      debtReserve: venue.reserves[loan.debtAsset],
    });
  }, [loan, newColNum, debtNum, prices.XLM, prices.USDC, venue]);

  const submit = async () => {
    if (!signer || !colWallet || addStroops <= 0n || addStroops > spendable) return;
    setErr(null);
    try {
      await topUpBorrowLoan({
        signer,
        collateralWallet: colWallet,
        loan,
        addAmount: addStroops,
        onPhase: setPhase,
      });
      await qc.invalidateQueries({ queryKey: ["borrow", subject] });
      await qc.invalidateQueries({ queryKey: ["private"] });
      onClose();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setPhase(null);
    }
  };

  return (
    <Modal open onOpenChange={(o) => { if (!o) onClose(); }} title="Top up encrypted collateral">
      <div className="space-y-4">
        <p className="text-[13px] leading-5 text-muted">
          Add more encrypted {colToken.symbol} to immediately lower your LTV and push your liquidation price further away.
        </p>

        <AmountWell
          label={`Additional collateral (${colToken.symbol})`}
          value={amountText}
          onChange={setAmountText}
          max={spendable > 0n ? () => setAmountText(toInput(spendable)) : undefined}
          hint={`Spendable: ${fmtAmount(spendable)} ${colToken.symbol}`}
        />

        <div className="rounded-2xl bg-well/70 p-4 text-[13px] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-muted">LTV</span>
            <span className="tabular-nums">
              {fmtPct(loan.ltvPct, 1)} → <strong className="text-[#05a800]">{fmtPct(nextMetrics.ltvPct, 1)}</strong>
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted">Health factor</span>
            <span className="tabular-nums">
              {loan.healthFactor.toFixed(2)} → <strong className="text-[#05a800]">{nextMetrics.healthFactor.toFixed(2)}</strong>
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-muted">Liquidation price (XLM)</span>
            <span className="tabular-nums">
              {fmtPrice(loan.liquidationPriceUsd)} → <strong className="text-ink">{fmtPrice(nextMetrics.liquidationPriceUsd)}</strong>
            </span>
          </div>
        </div>

        {err && <StatusNote tone="err">{err}</StatusNote>}

        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            icon="shield"
            disabled={!signer || !colWallet || addStroops <= 0n || addStroops > spendable || !!phase}
            onClick={() => void submit()}
          >
            {phase ?? "Confirm top-up"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ───────────── Repay & Withdraw Modal ───────────── */

function RepayModal({ loan, subject, onClose }: { loan: BorrowLoan; subject: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { signer, wallets } = useSession();
  const debtToken = loanTokenFor(loan.debtAsset, loan);
  const debtWallet = wallets[debtToken.contract];
  const debtView = usePrivateView(debtToken.contract);
  const spendable = debtView.data?.spendable ?? 0n;
  const fullDebt = BigInt(loan.debtAmount);

  const [amountText, setAmountText] = useState(toInput(fullDebt));
  const [phase, setPhase] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const payStroops = parseAmount(amountText) ?? 0n;
  const isFull = payStroops >= fullDebt;

  const submit = async () => {
    if (!signer || !debtWallet || payStroops <= 0n || payStroops > spendable) return;
    setErr(null);
    try {
      await repayBorrowLoan({
        signer,
        debtWallet,
        loan,
        repayAmount: payStroops,
        fullRepay: isFull,
        onPhase: setPhase,
      });
      await qc.invalidateQueries({ queryKey: ["borrow", subject] });
      await qc.invalidateQueries({ queryKey: ["private"] });
      onClose();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setPhase(null);
    }
  };

  return (
    <Modal open onOpenChange={(o) => { if (!o) onClose(); }} title="Repay private loan">
      <div className="space-y-4">
        <p className="text-[13px] leading-5 text-muted">
          Send encrypted {debtToken.symbol} to repay part or all of your debt. Repaying in full automatically returns your{" "}
          <strong className="text-ink">{fmtAmount(BigInt(loan.collateralAmount))} c{loan.collateralAsset}</strong> collateral to your private wallet.
        </p>

        <AmountWell
          label={`Repayment amount (${debtToken.symbol})`}
          value={amountText}
          onChange={setAmountText}
          max={() => setAmountText(toInput(spendable < fullDebt ? spendable : fullDebt))}
          hint={`Debt: ${fmtAmount(fullDebt)} ${debtToken.symbol} · Spendable: ${fmtAmount(spendable)} ${debtToken.symbol}`}
        />

        {payStroops > spendable && payStroops > 0n && (
          <StatusNote tone="warn">Repayment exceeds your spendable {debtToken.symbol} balance.</StatusNote>
        )}
        {err && <StatusNote tone="err">{err}</StatusNote>}

        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            icon="check"
            disabled={!signer || !debtWallet || payStroops <= 0n || payStroops > spendable || !!phase}
            onClick={() => void submit()}
          >
            {phase ?? (isFull ? "Repay in full & withdraw collateral" : "Submit partial repayment")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ───────────── Shield Public Tokens Helper Modal ───────────── */

function ShieldHelperModal({ asset, venue, subject, onClose }: { asset: BorrowAsset; venue: BorrowVenue; subject: string; onClose: () => void }) {
  const qc = useQueryClient();
  const { signer, wallets } = useSession();
  const token = tokenFor(asset, venue);
  const wallet = wallets[token.contract];
  const info = useAccountInfo(subject);
  const blendUsdc = asset === "USDC" && venue === "blend";
  const usdcName = blendUsdc ? "Blend Testnet USDC" : "Circle Testnet USDC";

  const [amountText, setAmountText] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const circleBal = useMemo(() => {
    const b = info.data?.balances?.find((x) =>
      asset === "XLM" ? x.code === "XLM" && !x.issuer : x.code === "USDC" && x.issuer === token.issuer,
    );
    return b ? Number(b.amount) : 0;
  }, [info.data, asset, token.issuer]);

  const hasTrustline = useMemo(() => {
    if (asset === "XLM") return true;
    return !!info.data?.balances?.some((x) => x.code === "USDC" && x.issuer === token.issuer);
  }, [info.data, asset, token.issuer]);

  const doTrustline = async () => {
    if (!signer || !token.issuer) return;
    setErr(null);
    setBusy(`Adding ${usdcName} trustline…`);
    try {
      if (blendUsdc) await addTrustline(signer, "USDC", token.issuer);
      else await addCircleUsdcTrustline(signer);
      await qc.invalidateQueries({ queryKey: ["account", subject] });
      setOk(`${usdcName} trustline added. You can now get test USDC and shield it.`);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  const doBlendFaucet = async () => {
    setErr(null);
    setOk(null);
    setBusy("Claiming Blend Testnet USDC…");
    try {
      const r = await fetch("/api/borrow/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: subject }) });
      const j = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(j.error ?? "Couldn't claim Blend Testnet USDC");
      setOk("Received 25 Blend Testnet USDC. Shield it below to use it privately.");
      await qc.invalidateQueries({ queryKey: ["account", subject] });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  const doShield = async () => {
    const amt = parseAmount(amountText);
    if (!wallet || !amt) return;
    setErr(null);
    setOk(null);
    setBusy(`Shielding ${asset} into ${token.symbol}…`);
    try {
      await wallet.shield(amt);
      setAmountText("");
      setOk(`Shielded into ${token.symbol}. You can now use it as private collateral.`);
      await qc.invalidateQueries({ queryKey: ["private"] });
      await qc.invalidateQueries({ queryKey: ["account", subject] });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open onOpenChange={(o) => { if (!o) onClose(); }} title={`Shield ${asset} into ${token.symbol}`}>
      <div className="space-y-4">
        <p className="text-[13px] leading-5 text-muted">
          {asset !== "USDC"
            ? "Shield public Testnet XLM into private cXLM so you can supply collateral or repay XLM debt privately."
            : blendUsdc
              ? "Blend Testnet v2.1 uses Blend's own Testnet USDC. Add its trustline, claim 25 (once every 24 hours) from Coffer's faucet, then shield it into private cUSDC here. XOXNO Lending uses Circle Testnet USDC instead."
              : "XOXNO Lending uses official Circle Testnet USDC. Claim public USDC from Circle's faucet, then shield it into private cUSDC here. Blend v2.1 uses Blend Testnet USDC instead."}
        </p>

        {asset === "USDC" && !hasTrustline && (
          <div className="rounded-2xl bg-well p-4">
            <div className="text-[13px] font-medium">Step 1: Add {usdcName} trustline</div>
            <p className="mt-1 text-[12px] text-muted">Your Stellar account needs a trustline before receiving {usdcName}.</p>
            <Button size="sm" variant="primary" className="mt-3" disabled={!!busy} onClick={() => void doTrustline()}>
              {busy ?? `Add ${blendUsdc ? "Blend" : "Circle"} USDC trustline`}
            </Button>
          </div>
        )}

        {asset === "USDC" && hasTrustline && blendUsdc && (
          <div className="flex items-center justify-between rounded-2xl bg-well/70 px-4 py-3 text-[13px]">
            <span>Need Blend Testnet USDC?</span>
            <button type="button" disabled={!!busy} onClick={() => void doBlendFaucet()} className="inline-flex cursor-pointer items-center gap-1 font-medium underline decoration-ink/30 underline-offset-4">
              Claim 25 USDC
            </button>
          </div>
        )}

        {asset === "USDC" && hasTrustline && !blendUsdc && (
          <div className="flex items-center justify-between rounded-2xl bg-well/70 px-4 py-3 text-[13px]">
            <span>Need public Testnet USDC?</span>
            <a
              href="https://faucet.circle.com"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-medium underline decoration-ink/30 underline-offset-4"
            >
              Open Circle Faucet <Icon name="external" size={13} />
            </a>
          </div>
        )}

        <AmountWell
          label={`Public ${asset} to shield`}
          value={amountText}
          onChange={setAmountText}
          max={circleBal > 0 ? () => setAmountText(String(Math.max(0, asset === "XLM" ? circleBal - 2 : circleBal))) : undefined}
          hint={`Public balance: ${circleBal.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${asset}`}
        />

        {err && <StatusNote tone="err">{err}</StatusNote>}
        {ok && <StatusNote tone="ok">{ok}</StatusNote>}

        <div className="flex justify-end gap-2 pt-1">
          <Button onClick={onClose}>Done</Button>
          <Button
            variant="primary"
            icon="shield"
            disabled={!wallet || !parseAmount(amountText) || !!busy}
            onClick={() => void doShield()}
          >
            {busy ?? `Shield into ${token.symbol}`}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ───────────── Chart & Stat helpers ───────────── */

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="p-4">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="mt-1 text-[20px] font-medium tracking-[-0.03em] tabular-nums"><RollingNumber value={value} /></div>
      {sub && <div className="mt-0.5 truncate text-[12px] text-muted">{sub}</div>}
    </Card>
  );
}

function TvlChart({ venue }: { venue: BorrowVenueStats | undefined }) {
  const [hover, setHover] = useState<number | null>(null);
  const history: BorrowHistoryPoint[] = venue?.history ?? [];
  const W = 720, Hh = 180;

  const geo = useMemo(() => {
    if (history.length < 2) return null;
    const vs = history.map((p) => p.tvlUsd);
    const lo = Math.min(...vs) * 0.96;
    const hi = Math.max(...vs) * 1.03 || 1;
    const t0 = history[0]!.ts;
    const t1 = history[history.length - 1]!.ts || t0 + 1;
    const x = (ts: number) => ((ts - t0) / Math.max(1, t1 - t0)) * W;
    const y = (v: number) => Hh - 14 - ((v - lo) / Math.max(1e-9, hi - lo)) * (Hh - 28);
    const xy = history.map((p) => [x(p.ts), y(p.tvlUsd)] as const);
    const line = xy.map(([a, b], i) => (i ? "L" : "M") + a.toFixed(1) + " " + b.toFixed(1)).join(" ");
    const area = line + ` L ${xy[xy.length - 1]![0].toFixed(1)} ${Hh} L ${xy[0]![0].toFixed(1)} ${Hh} Z`;
    return { line, area, xy };
  }, [history]);

  const activePt = hover !== null && history[hover] ? history[hover]! : history[history.length - 1];

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {venue && <img src={venue.logo} alt={venue.name} className="h-6 w-6 rounded-full object-cover ring-1 ring-ink/10" />}
          <div>
            <div className="text-[16px] tracking-[-0.02em]">{venue?.name ?? "Venue"} Stellar TVL (90d)</div>
            <div className="text-[12px] text-muted tabular-nums">
              {activePt ? `${fmtCompactUsd(activePt.tvlUsd)} · ${fmtDate(activePt.ts)}` : "Loading DefiLlama history…"}
            </div>
          </div>
        </div>
        {venue && (
          <a href={venue.contractUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] text-muted underline decoration-ink/25 underline-offset-4 hover:text-ink">
            Testnet contract
            <Icon name="external" size={12} />
          </a>
        )}
      </div>
      {!geo ? (
        <div className="mt-5 grid h-[180px] place-items-center rounded-2xl bg-surface text-[13px] text-muted">Loading Stellar TVL history…</div>
      ) : (
        <div className="mt-4">
          <svg
            viewBox={`0 0 ${W} ${Hh}`}
            className="h-[180px] w-full text-[#0c9a53] dark:text-[#3df29a]"
            onMouseLeave={() => setHover(null)}
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const idx = Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * (history.length - 1));
              setHover(Math.max(0, Math.min(history.length - 1, idx)));
            }}
          >
            <defs>
              <linearGradient id="borrowTvlFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            <path d={geo.area} fill="url(#borrowTvlFill)" />
            <path d={geo.line} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            {hover !== null && geo.xy[hover] && (
              <>
                <line x1={geo.xy[hover]![0]} y1={0} x2={geo.xy[hover]![0]} y2={Hh} stroke="currentColor" strokeOpacity="0.25" strokeDasharray="3 3" />
                <circle cx={geo.xy[hover]![0]} cy={geo.xy[hover]![1]} r="4.5" fill="currentColor" />
              </>
            )}
          </svg>
        </div>
      )}
    </Card>
  );
}
