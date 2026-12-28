"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EARN_SHARE_TOKENS, EARN_TOKENS, fmtAmount, parseAmount, short, txUrl } from "@/lib/config";
import { friendlyError } from "@/lib/client/engine";
import { fetchEarn, openAmount, submitEarn } from "@/lib/client/earn";
import { useAccountInfo, usePrivateView, useSession } from "@/lib/client/session";
import { EARN_STEPS, MIN_DEPOSIT, type EarnHistoryPoint, type EarnKind, type EarnRequest, type EarnStep, type EarnVenue, type EarnVenueStats } from "@/lib/earn-core";
import { AmountWell, LiveSteps, Modal, ProgressBars, Stepper, type LiveState } from "../kite/extra";
import { Icon, type IconName } from "../kite/icons";
import { Badge, Button, Card, Empty, PageTitle, Pager, Segmented, StatusNote, usePaged } from "../kite/ui";
import { TokenLogo } from "./token-ui";
import { RollingNumber, SlidingPill, useSlidingIndicator } from "../motion";
import { ConnectButton } from "./connect";

const XLM_T = EARN_TOKENS[0]!;
const shareTokenFor = (v: EarnVenue) => EARN_SHARE_TOKENS[v];

const fmtCompactUsd = (n: number | null | undefined) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n >= 1_000_000_000) return "$" + (n / 1_000_000_000).toFixed(2) + "B";
  if (n >= 1_000_000) return "$" + (n / 1_000_000).toFixed(2) + "M";
  if (n >= 1_000) return "$" + (n / 1_000).toFixed(1) + "K";
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
};

const fmtCompactXlm = (n: number | null | undefined) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(2) + "M XLM";
  if (n >= 1_000) return (n / 1_000).toFixed(1) + "K XLM";
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 }) + " XLM";
};

const fmtPct = (n: number | null | undefined, d = 1) =>
  n === null || n === undefined || !Number.isFinite(n) ? "—" : n.toFixed(d) + "%";

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "2-digit" });

const time = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const toInput = (v: bigint) => (Number(v) / 1e7).toString();

function useEarn(address: string | null) {
  return useQuery({ queryKey: ["earn", address], queryFn: () => fetchEarn(address), refetchInterval: 8_000 });
}

/* ───────────── Page ───────────── */

export function EarnView({ subject }: { subject: string }) {
  const { signer, wallets, unlockToken, unlocking } = useSession();
  const { data } = useEarn(subject);
  const [venueId, setVenueId] = useState<EarnVenue>("blend");
  const [help, setHelp] = useState(false);
  const venueRef = useSlidingIndicator<HTMLDivElement>([venueId]);

  const shareT = shareTokenFor(venueId);
  const unlocked = !!wallets[XLM_T.contract] && !!wallets[shareT.contract];
  const unlockEarn = async () => {
    await unlockToken(XLM_T.contract);
    await unlockToken(shareT.contract);
  };
  useEffect(() => {
    if ((signer?.kind === "burner" || signer?.kind === "passkey") && !unlocked) void unlockEarn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signer?.kind, unlocked]);

  const blend = data?.venues.blend;
  const defindex = data?.venues.defindex;
  const venue = venueId === "defindex" ? defindex : blend;

  return (
    <div>
      <PageTitle actions={<Button size="sm" icon="info" onClick={() => setHelp(true)}>How it works</Button>}>Earn</PageTitle>
      <p className="-mt-4 mb-6 max-w-[66ch] text-[14px] leading-6 text-muted">
        Earn yield on private XLM natively on Stellar Testnet. Choose between Blend and DeFindex — Coffer pools deposits into batches so your personal amount stays private and only batch totals touch the pool or vault.
      </p>

      {/* Venue selector cards */}
      <div ref={venueRef} className="relative grid gap-3 sm:grid-cols-2">
        <SlidingPill className="rounded-3xl ring-2 ring-ink/25" />
        {(["blend", "defindex"] as const).map((id) => {
          const v = id === "blend" ? blend : defindex;
          const active = venueId === id;
          const label = id === "blend" ? "Blend" : "DeFindex";
          const sub = id === "blend" ? "Testnet v2.1 Lending Pool" : "XLM Yield Vault";
          const logo = id === "blend" ? "/brand/blend.webp" : "/brand/defindex.webp";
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
              {v && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink/[0.06] pt-3 text-[12px] text-muted">
                  <span className="tabular-nums">Testnet: {fmtCompactUsd(v.testnetTvlUsd)} ({fmtCompactXlm(v.testnetTvlXlm)})</span>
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
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Venue stats */}
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon="vault" label={(venue?.name ?? "Protocol") + " Stellar TVL"} value={fmtCompactUsd(venue?.protocolTvlUsd)} sub="Live via DefiLlama" />
        <Stat
          icon="dollar"
          label="Testnet Pool TVL"
          value={fmtCompactUsd(venue?.testnetTvlUsd)}
          sub={venue?.testnetTvlXlm ? fmtCompactXlm(venue.testnetTvlXlm) : undefined}
        />
        <Stat
          icon="chart"
          label={venueId === "blend" ? "Testnet Supply APR" : "Strategy Supply APR"}
          value={fmtPct(venue?.supplyApr, 1)}
          sub={venue?.utilization !== null && venue?.utilization !== undefined ? `Utilization ${fmtPct(venue.utilization, 1)}` : undefined}
          tone="green"
        />
        <Stat
          icon="gauge"
          label="Share price"
          value={venue?.sharePriceXlm ? venue.sharePriceXlm.toFixed(4) + " XLM" : "—"}
          sub={venue?.sharePriceXlm && venue?.xlmPriceUsd ? fmtCompactUsd(venue.sharePriceXlm * venue.xlmPriceUsd) + " / " + shareT.symbol : undefined}
        />
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <ActionCard subject={subject} venueId={venueId} venue={venue} unlocked={unlocked} unlocking={unlocking} onUnlock={unlockEarn} />
        <div className="grid min-w-0 gap-6">
          <Position venueId={venueId} venue={venue} unlocked={unlocked} />
          <HistoryChart venue={venue} />
        </div>
      </div>

      <div className="mt-6">
        <Requests requests={data?.requests ?? []} />
      </div>

      <Modal open={help} onOpenChange={setHelp} title="How Earn works" wide>
        <LiveSteps
          steps={[
            { label: "Shield XLM into private cXLM", state: "done", detail: "Use test XLM from Friendbot and shield it into private cXLM. Your private balance stays hidden on Stellar." },
            { label: "Choose Blend or DeFindex", state: "done", detail: "Send private cXLM to Earn for either the Blend Testnet v2.1 lending pool or the DeFindex XLM yield vault. Nobody can see your amount." },
            { label: "Batched & supplied natively on Stellar", state: "done", detail: "Earn groups deposits into a batch, unwraps only the batch total, and supplies it directly into the Blend pool or DeFindex vault on Stellar Testnet." },
            { label: "Receive private cEARN shares", state: "done", detail: "Earn sends you private cBLEND (Blend) or cDFX (DeFindex) shares representing your part of the position. Your share balance stays encrypted." },
            { label: "Withdraw any time", state: "done", detail: "Send your cBLEND or cDFX shares back for the venue you used. Earn withdraws XLM directly from Blend or DeFindex, wraps it into cXLM, and sends it back privately." },
          ]}
        />
        <p className="mt-4 text-[13px] leading-5 text-muted">
          Everything settles natively on Stellar Testnet with no cross-chain bridge. Coffer&apos;s Earn service decrypts your deposit only to split shares accurately and never shares your amount.
        </p>
        <div className="mt-4"><Button size="sm" href="/docs/earn" iconRight="arrow-right">Read the Earn guide</Button></div>
      </Modal>
    </div>
  );
}

function Stat({ icon, label, value, sub, tone }: { icon: IconName; label: string; value: string; sub?: string; tone?: "green" }) {
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <div className="flex items-center gap-2 text-[13px] text-muted"><Icon name={icon} size={16} /><span className="truncate">{label}</span></div>
      <div className={"mt-2 truncate text-[22px] tracking-[-0.04em] tabular-nums sm:text-[26px] " + (tone === "green" ? "text-[#0c9a53] dark:text-[#3df29a]" : "")}><RollingNumber value={value} /></div>
      {sub && <div className="mt-1 truncate text-[12px] text-muted tabular-nums">{sub}</div>}
    </Card>
  );
}

/* ───────────── Position ───────────── */

function Position({ venueId, venue, unlocked }: { venueId: EarnVenue; venue?: EarnVenueStats; unlocked: boolean }) {
  const shareT = shareTokenFor(venueId);
  const shares = usePrivateView(shareT.contract).data;
  const xlm = usePrivateView(XLM_T.contract).data;
  const total = shares ? shares.spendable + shares.pending : null;
  const estXlm = total !== null && venue?.sharePriceXlm ? (Number(total) / 1e7) * venue.sharePriceXlm : null;
  const estUsd = estXlm !== null && venue?.xlmPriceUsd ? estXlm * venue.xlmPriceUsd : null;
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[18px] tracking-[-0.03em]">Your position</div>
        <span className="inline-flex items-center gap-1.5 text-[12px] text-muted"><Icon name="lock" size={14} />Read on this device</span>
      </div>
      {!unlocked ? (
        <p className="mt-3 text-[14px] text-muted">Unlock Earn to see your private cXLM and {shareT.symbol} shares.</p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Figure
            label={"Est. value (" + (venue?.name ?? "Venue") + ")"}
            value={estXlm === null ? "…" : estXlm.toLocaleString("en-US", { maximumFractionDigits: 4 }) + " XLM"}
            sub={estUsd !== null ? fmtCompactUsd(estUsd) : undefined}
          />
          <Figure
            label="Shares"
            value={total === null ? "…" : fmtAmount(total) + " " + shareT.symbol}
            sub={shares && shares.pending > 0n ? fmtAmount(shares.pending) + " arriving" : undefined}
          />
          <Figure
            label="Private XLM"
            value={xlm ? fmtAmount(xlm.spendable + xlm.pending) + " cXLM" : "…"}
            sub={xlm && xlm.pending > 0n ? fmtAmount(xlm.pending) + " arriving" : undefined}
          />
        </div>
      )}
    </Card>
  );
}

function Figure({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-surface p-4 ring-1 ring-inset ring-ink/[0.06]">
      <div className="truncate text-[12px] text-muted">{label}</div>
      <div className="mt-1 truncate text-[18px] tracking-[-0.03em] tabular-nums"><RollingNumber value={value} /></div>
      {sub && <div className="mt-0.5 truncate text-[12px] text-muted tabular-nums">{sub}</div>}
    </div>
  );
}

/* ───────────── Chart (DefiLlama Stellar TVL History) ───────────── */

function HistoryChart({ venue }: { venue?: EarnVenueStats }) {
  const [hover, setHover] = useState<number | null>(null);
  const history: EarnHistoryPoint[] = venue?.history ?? [];
  const W = 600, Hh = 180, P = 6;
  const geo = useMemo(() => {
    if (history.length < 2) return null;
    const t0 = history[0]!.ts, t1 = history[history.length - 1]!.ts;
    let lo = Math.min(...history.map((p) => p.tvlUsd));
    let hi = Math.max(...history.map((p) => p.tvlUsd));
    if (hi - lo < 1e-6) { hi += Math.abs(hi) * 0.05 || 1; lo -= Math.abs(lo) * 0.05 || 1; }
    const x = (t: number) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
    const y = (v: number) => P + (1 - (v - lo) / (hi - lo)) * (Hh - 2 * P);
    const xy = history.map((p) => [x(p.ts), y(p.tvlUsd)] as const);
    const line = xy.map(([a, b], i) => (i ? "L" : "M") + a.toFixed(1) + " " + b.toFixed(1)).join(" ");
    const area = line + ` L ${xy[xy.length - 1]![0].toFixed(1)} ${Hh} L ${xy[0]![0].toFixed(1)} ${Hh} Z`;
    return { line, area, xy, lo, hi, t0, t1 };
  }, [history]);

  const activePt = hover !== null && history[hover] ? history[hover]! : history[history.length - 1];

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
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
              const fx = ((e.clientX - r.left) / r.width) * W;
              let best = 0;
              geo.xy.forEach(([px], i) => { if (Math.abs(px - fx) < Math.abs(geo.xy[best]![0] - fx)) best = i; });
              setHover(best);
            }}
          >
            <path d={geo.area} fill="currentColor" opacity={0.09} />
            <path d={geo.line} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            {hover !== null && geo.xy[hover] && (
              <line x1={geo.xy[hover]![0]} x2={geo.xy[hover]![0]} y1={0} y2={Hh} stroke="currentColor" strokeOpacity={0.35} vectorEffect="non-scaling-stroke" />
            )}
          </svg>
          <div className="mt-2 flex justify-between gap-3 text-[12px] text-muted tabular-nums">
            <span className="truncate">{fmtDate(geo.t0)}</span>
            <span className="truncate">Low {fmtCompactUsd(geo.lo)} · High {fmtCompactUsd(geo.hi)}</span>
            <span className="truncate">{fmtDate(geo.t1)}</span>
          </div>
        </div>
      )}
    </Card>
  );
}

/* ───────────── Deposit / withdraw ───────────── */

function ActionCard({
  subject, venueId, venue, unlocked, unlocking, onUnlock,
}: {
  subject: string; venueId: EarnVenue; venue?: EarnVenueStats; unlocked: boolean; unlocking: boolean; onUnlock: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"Deposit" | "Withdraw">("Deposit");
  const { signer } = useSession();
  return (
    <Card className="p-6">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[14px] font-medium">
          {venue && <img src={venue.logo} alt={venue.name} className="h-5 w-5 rounded-full object-cover" />}
          <span>{venue?.name ?? (venueId === "blend" ? "Blend" : "DeFindex")}</span>
        </div>
        <span className="text-[12px] text-muted">Stellar Testnet</span>
      </div>
      <Segmented options={["Deposit", "Withdraw"] as const} value={mode} onChange={setMode} label="Earn action" />
      <div className="mt-5">
        {!signer ? (
          <div>
            <p className="text-[14px] leading-6 text-muted">Connect a wallet to deposit private cXLM into {venueId === "defindex" ? "DeFindex" : "Blend"} or withdraw your shares. Rates, TVL and charts stay live without connecting.</p>
            <div className="mt-4"><ConnectButton variant="primary" /></div>
          </div>
        ) : !unlocked ? (
          <div>
            <p className="text-[14px] leading-6 text-muted">Unlock Earn to use your private cXLM and {shareTokenFor(venueId).symbol} shares. Your wallet asks for a signature once for each.</p>
            <Button variant="dark" className="mt-4 w-full" icon="unlock" loading={unlocking} onClick={() => void onUnlock()}>Unlock Earn</Button>
          </div>
        ) : mode === "Deposit" ? (
          <DepositFlow subject={subject} venueId={venueId} venue={venue} />
        ) : (
          <WithdrawFlow venueId={venueId} venue={venue} />
        )}
      </div>
    </Card>
  );
}

function useRun() {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const qc = useQueryClient();
  async function run(label: string, f: (set: (s: string) => void) => Promise<string | void>) {
    setErr(null); setOk(null); setBusy(label);
    try {
      const m = await f(setBusy);
      if (m) setOk(m);
      for (const k of ["earn", "private", "account"]) void qc.invalidateQueries({ queryKey: [k] });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }
  return { busy, err, ok, run };
}

function Check({ done, label, children }: { done: boolean; label: string; children?: React.ReactNode }) {
  return (
    <li className="flex min-w-0 items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3 ring-1 ring-inset ring-ink/[0.06]">
      <span className="flex min-w-0 items-center gap-2.5 text-[14px]">
        <span className={"grid h-5 w-5 shrink-0 place-items-center rounded-full " + (done ? "bg-[#05a800] text-white" : "bg-ink/[0.08]")}>{done && <Icon name="check" size={12} />}</span>
        <span className="truncate">{label}</span>
      </span>
      {!done && children}
    </li>
  );
}

function DepositFlow({ subject, venueId, venue }: { subject: string; venueId: EarnVenue; venue?: EarnVenueStats }) {
  const { signer, wallets } = useSession();
  const acct = useAccountInfo(subject);
  const shareT = shareTokenFor(venueId);
  const pv = usePrivateView(XLM_T.contract).data;
  const sv = usePrivateView(shareT.contract).data;
  const [step, setStep] = useState(0);
  const [wrapAmt, setWrapAmt] = useState("");
  const [amt, setAmt] = useState("");
  const { busy, err, ok, run } = useRun();
  const w = wallets[XLM_T.contract], sw = wallets[shareT.contract];
  const funded = !!acct.data?.funded;
  const xlmBal = acct.data?.balances.find((b) => b.code === "XLM");
  const pub = xlmBal ? BigInt(xlmBal.amount) : 0n;
  const wrap = parseAmount(wrapAmt), amount = parseAmount(amt);
  const estShares = amount && venue?.sharePriceXlm ? (Number(amount) / 1e7) / venue.sharePriceXlm : null;
  const venueName = venue?.name ?? (venueId === "blend" ? "Blend" : "DeFindex");

  return (
    <div>
      <Stepper steps={["Shield XLM", "Deposit"]} at={step} onPick={setStep} />
      <div className="mt-5 space-y-4">
        {step === 0 && (
          <>
            <ul className="space-y-2">
              <Check done={funded} label="Account has test XLM">
                <Button
                  size="sm"
                  loading={busy === "faucet"}
                  onClick={() =>
                    void run("faucet", async () => {
                      const r = await fetch("/api/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: subject }) });
                      if (!r.ok) throw new Error("Friendbot didn't answer");
                      await acct.refetch();
                      return "10,000 test XLM added from Friendbot.";
                    })
                  }
                >
                  Get XLM
                </Button>
              </Check>
              {pv && !pv.registered && (
                <Check done={false} label="Set up private cXLM">
                  <Button size="sm" loading={busy === "regu"} disabled={!w} onClick={() => void run("regu", async () => { await w!.register(); return "Private cXLM is ready."; })}>Set up</Button>
                </Check>
              )}
              {sv && !sv.registered && (
                <Check done={false} label={"Set up private " + shareT.symbol + " shares"}>
                  <Button size="sm" loading={busy === "regs"} disabled={!sw} onClick={() => void run("regs", async () => { await sw!.register(); return `Private ${shareT.symbol} shares are ready.`; })}>Set up</Button>
                </Check>
              )}
            </ul>

            <AmountWell
              label="Shield XLM into private cXLM"
              suffix="XLM"
              value={wrapAmt}
              onChange={setWrapAmt}
              hint={"Available: " + fmtAmount(pub) + " XLM"}
              max={() => setWrapAmt(toInput(pub > 50_000_000n ? pub - 50_000_000n : 0n))}
            />
            <Button
              variant="dark"
              className="w-full"
              loading={busy === "wrap"}
              disabled={!w || !pv?.registered || !wrap || wrap > pub}
              onClick={() => void run("wrap", async () => { await w!.shield(wrap!); setWrapAmt(""); return "Shielded into private cXLM. Merge it below to spend."; })}
            >
              Shield XLM
            </Button>
            {pv && pv.pending > 0n && (
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3 ring-1 ring-inset ring-ink/[0.06]">
                <span className="truncate text-[13px] tabular-nums">{fmtAmount(pv.pending)} cXLM ready to merge</span>
                <Button size="sm" loading={busy === "merge"} disabled={!w} onClick={() => void run("merge", async () => { await w!.merge(); return "Merged into spendable cXLM."; })}>Merge</Button>
              </div>
            )}
            <Button className="w-full" iconRight="arrow-right" onClick={() => setStep(1)}>
              Continue to deposit
            </Button>
          </>
        )}

        {step === 1 && (
          <>
            {sv && !sv.registered && (
              <ul className="space-y-2">
                <Check done={false} label={"Set up private " + shareT.symbol + " shares"}>
                  <Button size="sm" loading={busy === "regs"} disabled={!sw} onClick={() => void run("regs", async () => { await sw!.register(); return `Private ${shareT.symbol} shares are ready.`; })}>Set up</Button>
                </Check>
              </ul>
            )}
            <AmountWell
              label={`Deposit into ${venueName}`}
              suffix="cXLM"
              value={amt}
              onChange={setAmt}
              hint={pv ? "Available: " + fmtAmount(pv.spendable) + " cXLM" : "…"}
              max={pv ? () => setAmt(toInput(pv.spendable)) : undefined}
            />
            <div className="flex items-center justify-between text-[13px] text-muted tabular-nums">
              <span>Estimated shares</span>
              <span>{estShares ? estShares.toLocaleString("en-US", { maximumFractionDigits: 4 }) + " " + shareT.symbol : "—"}</span>
            </div>
            {amount && amount < MIN_DEPOSIT && <p className="text-[12px] text-muted">Minimum deposit is 1 cXLM.</p>}
            <Button
              variant="dark"
              className="w-full"
              loading={!!busy}
              disabled={!signer || !w || !sv?.registered || !amount || amount < MIN_DEPOSIT || !pv || amount > pv.spendable}
              onClick={() =>
                void run("Depositing…", async (set) => {
                  await submitEarn(signer!, w!, "deposit", amount!, venueId, set);
                  setAmt("");
                  return `Deposit queued for ${venueName}. Track it below.`;
                })
              }
            >
              {busy ?? `Deposit privately into ${venueName}`}
            </Button>
          </>
        )}

        {err && <StatusNote tone="err">{err}</StatusNote>}
        {ok && <StatusNote tone="ok">{ok}</StatusNote>}
      </div>
    </div>
  );
}

function WithdrawFlow({ venueId, venue }: { venueId: EarnVenue; venue?: EarnVenueStats }) {
  const { signer, wallets } = useSession();
  const shareT = shareTokenFor(venueId);
  const sv = usePrivateView(shareT.contract).data;
  const [amt, setAmt] = useState("");
  const { busy, err, ok, run } = useRun();
  const sw = wallets[shareT.contract];
  const amount = parseAmount(amt);
  const estXlm = amount && venue?.sharePriceXlm ? (Number(amount) / 1e7) * venue.sharePriceXlm : null;
  const venueName = venue?.name ?? (venueId === "blend" ? "Blend" : "DeFindex");

  return (
    <div className="space-y-4">
      {sv && sv.pending > 0n && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3 ring-1 ring-inset ring-ink/[0.06]">
          <span className="truncate text-[13px] tabular-nums">{fmtAmount(sv.pending)} {shareT.symbol} arriving</span>
          <Button size="sm" loading={busy === "merge"} disabled={!sw} onClick={() => void run("merge", async () => { await sw!.merge(); return "Shares merged into your balance."; })}>Merge</Button>
        </div>
      )}
      <AmountWell
        label={`Withdraw from ${venueName}`}
        suffix={shareT.symbol}
        value={amt}
        onChange={setAmt}
        hint={sv ? "Available: " + fmtAmount(sv.spendable) + " " + shareT.symbol : "…"}
        max={sv ? () => setAmt(toInput(sv.spendable)) : undefined}
      />
      <div className="flex items-center justify-between text-[13px] text-muted tabular-nums">
        <span>Estimated return</span>
        <span>{estXlm ? estXlm.toLocaleString("en-US", { maximumFractionDigits: 4 }) + " cXLM" : "—"}</span>
      </div>
      <Button
        variant="dark"
        className="w-full"
        loading={!!busy}
        disabled={!signer || !sw || !amount || !sv || amount > sv.spendable}
        onClick={() =>
          void run("Withdrawing…", async (set) => {
            await submitEarn(signer!, sw!, "redeem", amount!, venueId, set);
            setAmt("");
            return `Withdrawal queued from ${venueName}. Track it below.`;
          })
        }
      >
        {busy ?? `Withdraw from ${venueName}`}
      </Button>
      {err && <StatusNote tone="err">{err}</StatusNote>}
      {ok && <StatusNote tone="ok">{ok}</StatusNote>}
    </div>
  );
}

/* ───────────── Requests & progress ───────────── */

function Requests({ requests }: { requests: EarnRequest[] }) {
  const { wallets } = useSession();
  const paged = usePaged(requests, 8);
  const [open, setOpen] = useState<EarnRequest | null>(null);
  const live = open ? requests.find((r) => r.id === open.id) ?? open : null;

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[18px] tracking-[-0.03em]">Your Earn activity</div>
        <span className="text-[12px] text-muted">{requests.length ? `${requests.length} total` : ""}</span>
      </div>
      {!requests.length ? (
        <div className="mt-4"><Empty title="No deposits yet" text="Deposit private cXLM into Blend or DeFindex above. Each step updates live here." /></div>
      ) : (
        <>
          <ul className="mt-4 divide-y divide-ink/[0.06]">
            {paged.rows.map((r) => {
              const stepIdx = Math.max(0, EARN_STEPS[r.kind].findIndex((s) => s.s === r.status));
              const done = r.status === "in_vault" || r.status === "done";
              const rShare = shareTokenFor(r.venue);
              const amt = openAmount(wallets[r.kind === "deposit" ? XLM_T.contract : rShare.contract], r.seal);
              const venueLabel = r.venue === "defindex" ? "DeFindex" : "Blend";
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <TokenLogo symbol={r.kind === "deposit" ? "XLM" : rShare.symbol} size={28} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[14px]">
                        <span className="font-medium">{r.kind === "deposit" ? "Deposit" : "Withdraw"}</span>
                        <Badge tone="neutral">{venueLabel}</Badge>
                        {amt !== null && (
                          <span className="tabular-nums text-muted">
                            {fmtAmount(amt)} {r.kind === "deposit" ? "cXLM" : rShare.symbol}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[12px] text-muted">{time(r.createdAt)}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {r.status === "rejected" ? (
                      <Badge tone="red">Rejected</Badge>
                    ) : (
                      <div className="w-64 sm:w-72">
                        <ProgressBars stages={EARN_STEPS[r.kind].map((st, idx) => ({ label: st.label, state: done || idx < stepIdx ? "done" : idx === stepIdx ? "now" : "wait" }))} />
                      </div>
                    )}
                    <Button size="sm" onClick={() => setOpen(r)}>Details</Button>
                  </div>
                </li>
              );
            })}
          </ul>
          <Pager {...paged} label="requests" />
        </>
      )}

      <Modal open={!!live} onOpenChange={(o) => !o && setOpen(null)} title={live ? `${live.kind === "deposit" ? "Deposit" : "Withdraw"} · ${live.venue === "defindex" ? "DeFindex" : "Blend"}` : ""} wide>
        {live && <RequestDetail r={live} />}
      </Modal>
    </Card>
  );
}

function TxA({ tx }: { tx: string }) {
  return (
    <a href={txUrl(tx)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline decoration-ink/25 underline-offset-4 hover:text-ink">
      {short(tx, 5)}
      <Icon name="external" size={12} />
    </a>
  );
}

function RequestDetail({ r }: { r: EarnRequest }) {
  const { wallets } = useSession();
  const venueLabel = r.venue === "defindex" ? "DeFindex XLM Vault" : "Blend Testnet v2.1 Pool";
  const rShare = shareTokenFor(r.venue);
  const inAmt = openAmount(wallets[r.kind === "deposit" ? XLM_T.contract : rShare.contract], r.seal);
  const outAmt = openAmount(wallets[r.kind === "deposit" ? rShare.contract : XLM_T.contract], r.payoutSeal);
  const stepMap = new Map<string, EarnStep>(r.steps.map((s) => [s.s, s]));
  const details: Record<string, string> = {
    batched: "Grouped into a batch so only the batch total becomes public.",
    unwrapped: "Batch total unwrapped to native XLM on Stellar Testnet.",
    out_of_vault: `Withdrawn from ${venueLabel} on Stellar Testnet.`,
    in_vault: `Supplied into ${venueLabel} on Stellar Testnet. Your private ${rShare.symbol} shares were sent.`,
    done: "Private cXLM is back in your wallet.",
  };

  const list = EARN_STEPS[r.kind].map((st) => {
    const hit = stepMap.get(st.s);
    const state: LiveState = r.status === "rejected" ? "fail" : hit ? "done" : "wait";
    return {
      label: st.label,
      state,
      detail: (
        <>
          {details[st.s]} {hit?.tx && <> · <TxA tx={hit.tx} /></>}
        </>
      ),
    };
  });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Figure label="Sent" value={inAmt !== null ? `${fmtAmount(inAmt)} ${r.kind === "deposit" ? "cXLM" : rShare.symbol}` : "Private"} sub={r.txHash ? short(r.txHash, 6) : undefined} />
        <Figure label="Received" value={outAmt !== null ? `${fmtAmount(outAmt)} ${r.kind === "deposit" ? rShare.symbol : "cXLM"}` : (r.payoutTx ? "Private" : "Pending")} sub={r.payoutTx ? short(r.payoutTx, 6) : undefined} />
      </div>
      <LiveSteps steps={list} />
      {r.note && <StatusNote tone="err">{r.note}</StatusNote>}
      <div className="flex flex-wrap gap-4 pt-2 text-[12px] text-muted">
        <span>Deposit tx: <TxA tx={r.txHash} /></span>
        {r.payoutTx && <span>Payout tx: <TxA tx={r.payoutTx} /></span>}
      </div>
    </div>
  );
}
