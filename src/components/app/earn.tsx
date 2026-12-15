"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EARN, EARN_TOKENS, SEPOLIA_EXPLORER, fmtAmount, parseAmount, txUrl } from "@/lib/config";
import { friendlyError } from "@/lib/client/engine";
import { addUsdcTrustline, claimEarnFaucet, fetchEarn, openAmount, submitEarn } from "@/lib/client/earn";
import { useAccountInfo, usePrivateView, useSession } from "@/lib/client/session";
import { EARN_STEPS, MIN_DEPOSIT, type EarnKind, type EarnRequest, type EarnStats, type EarnStep } from "@/lib/earn-core";
import { AmountWell, LiveSteps, Modal, ProgressBars, Stepper, type LiveState } from "../kite/extra";
import { Icon, type IconName } from "../kite/icons";
import { Badge, Button, Card, Empty, PageTitle, Pager, Segmented, StatusNote, usePaged } from "../kite/ui";
import { TokenLogo } from "./token-ui";

const [USDC_T, EARN_T] = EARN_TOKENS as [(typeof EARN_TOKENS)[number], (typeof EARN_TOKENS)[number]];
const pct = (n: number | undefined, d = 2) => (n === undefined || !Number.isFinite(n) ? "—" : (n * 100).toFixed(d) + "%");
const usd = (n: number | undefined) => (n === undefined ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }));
const time = (ms: number) => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const toInput = (v: bigint) => (Number(v) / 1e7).toString();

function useEarn(address: string | null) {
  return useQuery({ queryKey: ["earn", address], queryFn: () => fetchEarn(address), refetchInterval: 6_000 });
}

/* ───────────── Page ───────────── */

export function EarnView({ subject }: { subject: string }) {
  const { signer, wallets, unlockToken, unlocking } = useSession();
  const { data } = useEarn(subject);
  const [help, setHelp] = useState(false);
  const unlocked = !!wallets[USDC_T.contract] && !!wallets[EARN_T.contract];
  const unlockEarn = async () => { await unlockToken(USDC_T.contract); await unlockToken(EARN_T.contract); };
  useEffect(() => {
    if (signer?.kind === "burner" && !unlocked) void unlockEarn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signer?.kind, unlocked]);
  const s = data?.stats ?? undefined;
  return (
    <div>
      <PageTitle actions={<Button size="sm" icon="info" onClick={() => setHelp(true)}>How it works</Button>}>Earn</PageTitle>
      <div className="-mt-4 mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[62ch] text-[14px] leading-6 text-muted">Earn interest on private USDC. Coffer pools deposits into a Morpho vault on Ethereum Sepolia. Your amount stays private. Only each batch total is public.</p>
        <a href="https://morpho.org" target="_blank" rel="noreferrer" aria-label="Powered by Morpho" className="shrink-0">
          <img src="/brand/powered-by-morpho-light.svg" alt="Powered by Morpho" className="h-8 w-auto dark:hidden" />
          <img src="/brand/powered-by-morpho-dark.svg" alt="Powered by Morpho" className="hidden h-8 w-auto dark:block" />
        </a>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon="vault" label="Total in vault" value={usd(s?.totalAssets)} />
        <Stat icon="chart" label="Supply APY" value={pct(s?.supplyApy)} tone="green" />
        <Stat icon="gauge" label="Utilization" value={pct(s?.utilization, 1)} />
        <Stat icon="dollar" label="Share price" value={s ? s.sharePrice.toFixed(6) + " USDC" : "—"} />
      </div>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <ActionCard subject={subject} stats={s} unlocked={unlocked} unlocking={unlocking} onUnlock={unlockEarn} />
        <div className="grid min-w-0 gap-6">
          <Position stats={s} unlocked={unlocked} />
          <HistoryChart history={data?.history ?? []} />
        </div>
      </div>
      <div className="mt-6">
        <Requests requests={data?.requests ?? []} />
      </div>
      <Modal open={help} onOpenChange={setHelp} title="How Earn works" wide>
        <LiveSteps
          steps={[
            { label: "Get test USDC and make it private", state: "done", detail: "Add USDC to your account, claim test USDC, then make it private. Your private USDC balance is hidden on Stellar." },
            { label: "Deposit privately", state: "done", detail: "You send private USDC to Earn. Nobody can see how much." },
            { label: "Batched, unwrapped and routed", state: "done", detail: <>Earn groups deposits into a batch and unwraps the total, then routes it through NEAR Intents (via <a href="https://www.usetidepool.tech" target="_blank" rel="noreferrer" className="underline">Tidepool</a>, the testnet version of NEAR Intents) to USDC on Ethereum Sepolia. Only the batch total is public.</> },
            { label: "Deposited into the Morpho vault", state: "done", detail: "The Sepolia USDC is deposited into the Coffer Earn USDC vault, which lends on Morpho. You get private cEARN shares for your part." },
            { label: "Withdraw any time", state: "done", detail: "The reverse: send your shares back, Earn redeems them from the Morpho vault, routes the USDC through NEAR Intents back to Stellar, wraps it and sends you private USDC." },
          ]}
        />
        <p className="mt-4 text-[13px] leading-5 text-muted">Each bridge trip costs about 0.26%. Coffer&apos;s Earn service reads your amount so it can give you the right number of shares. It never shows it to anyone else.</p>
        <div className="mt-4"><Button size="sm" href="/docs/earn" iconRight="arrow-right">Read the Earn guide</Button></div>
      </Modal>
    </div>
  );
}

function Stat({ icon, label, value, tone }: { icon: IconName; label: string; value: string; tone?: "green" }) {
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <div className="flex items-center gap-2 text-[13px] text-muted"><Icon name={icon} size={16} />{label}</div>
      <div className={"mt-2 truncate text-[22px] tracking-[-0.04em] tabular-nums sm:text-[26px] " + (tone === "green" ? "text-[#0c9a53] dark:text-[#3df29a]" : "")}>{value}</div>
    </Card>
  );
}

/* ───────────── Position ───────────── */

function Position({ stats, unlocked }: { stats?: EarnStats; unlocked: boolean }) {
  const shares = usePrivateView(EARN_T.contract).data;
  const usdc = usePrivateView(USDC_T.contract).data;
  const total = shares ? shares.spendable + shares.pending : null;
  const value = total !== null && stats ? (Number(total) / 1e7) * stats.sharePrice : null;
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div className="text-[18px] tracking-[-0.03em]">Your position</div>
        <span className="inline-flex items-center gap-1.5 text-[12px] text-muted"><Icon name="lock" size={14} />Read on this device</span>
      </div>
      {!unlocked ? (
        <p className="mt-3 text-[14px] text-muted">Unlock Earn to see your shares and private USDC.</p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Figure label="Value" value={value === null ? "…" : value.toLocaleString("en-US", { maximumFractionDigits: 4 }) + " USDC"} />
          <Figure label="Shares" value={total === null ? "…" : fmtAmount(total) + " cEARN"} sub={shares && shares.pending > 0n ? fmtAmount(shares.pending) + " arriving" : undefined} />
          <Figure label="Private USDC" value={usdc ? fmtAmount(usdc.spendable + usdc.pending) + " USDC" : "…"} sub={usdc && usdc.pending > 0n ? fmtAmount(usdc.pending) + " arriving" : undefined} />
        </div>
      )}
    </Card>
  );
}
function Figure({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-2xl bg-surface p-4 ring-1 ring-inset ring-ink/[0.06]">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="mt-1 truncate text-[18px] tracking-[-0.03em] tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 truncate text-[12px] text-muted">{sub}</div>}
    </div>
  );
}

/* ───────────── Chart ───────────── */

function HistoryChart({ history }: { history: EarnStats[] }) {
  const [metric, setMetric] = useState<"Share price" | "APY">("Share price");
  const [hover, setHover] = useState<number | null>(null);
  const pts = history.map((h) => ({ t: h.ts, v: metric === "APY" ? h.supplyApy * 100 : h.sharePrice }));
  const W = 600, Hh = 180, P = 6;
  const geo = useMemo(() => {
    if (pts.length < 2) return null;
    const t0 = pts[0]!.t, t1 = pts[pts.length - 1]!.t;
    let lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v));
    if (hi - lo < 1e-12) { hi += Math.abs(hi) * 1e-6 || 1e-6; lo -= Math.abs(lo) * 1e-6 || 1e-6; }
    const x = (t: number) => P + ((t - t0) / Math.max(1, t1 - t0)) * (W - 2 * P);
    const y = (v: number) => P + (1 - (v - lo) / (hi - lo)) * (Hh - 2 * P);
    const xy = pts.map((p) => [x(p.t), y(p.v)] as const);
    const line = xy.map(([a, b], i) => (i ? "L" : "M") + a.toFixed(1) + " " + b.toFixed(1)).join(" ");
    return { xy, line, area: line + " L" + xy[xy.length - 1]![0].toFixed(1) + " " + Hh + " L" + xy[0]![0].toFixed(1) + " " + Hh + " Z", lo, hi, t0, t1 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history, metric]);
  const fmt = (v: number) => (metric === "APY" ? v.toFixed(2) + "%" : v.toFixed(6));
  const h = hover !== null ? pts[hover] : pts[pts.length - 1];
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[18px] tracking-[-0.03em]">History</div>
          <div className="truncate text-[13px] text-muted tabular-nums">{h ? fmt(h.v) + " · " + time(h.t) : "—"}</div>
        </div>
        <Segmented options={["Share price", "APY"] as const} value={metric} onChange={setMetric} label="Chart" />
      </div>
      {!geo ? (
        <p className="mt-6 text-[14px] text-muted">The chart fills in as Earn samples the vault every few minutes.</p>
      ) : (
        <div className="mt-4">
          <svg viewBox={"0 0 " + W + " " + Hh} preserveAspectRatio="none" className="h-[180px] w-full text-[#0c9a53] dark:text-[#3df29a]" role="img" aria-label={metric + " history"}
            onMouseLeave={() => setHover(null)}
            onMouseMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              const fx = ((e.clientX - r.left) / r.width) * W;
              let best = 0;
              geo.xy.forEach(([px], i) => { if (Math.abs(px - fx) < Math.abs(geo.xy[best]![0] - fx)) best = i; });
              setHover(best);
            }}>
            <path d={geo.area} fill="currentColor" opacity={0.08} />
            <path d={geo.line} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            {hover !== null && <line x1={geo.xy[hover]![0]} x2={geo.xy[hover]![0]} y1={0} y2={Hh} stroke="currentColor" strokeOpacity={0.35} vectorEffect="non-scaling-stroke" />}
          </svg>
          <div className="mt-2 flex justify-between gap-3 text-[12px] text-muted tabular-nums">
            <span className="truncate">{time(geo.t0)}</span>
            <span className="truncate">Low {fmt(geo.lo)} · High {fmt(geo.hi)}</span>
            <span className="truncate">{time(geo.t1)}</span>
          </div>
        </div>
      )}
    </Card>
  );
}

/* ───────────── Deposit / withdraw ───────────── */

function ActionCard({ subject, stats, unlocked, unlocking, onUnlock }: { subject: string; stats?: EarnStats; unlocked: boolean; unlocking: boolean; onUnlock: () => Promise<void> }) {
  const [mode, setMode] = useState<"Deposit" | "Withdraw">("Deposit");
  return (
    <Card className="p-6">
      <Segmented options={["Deposit", "Withdraw"] as const} value={mode} onChange={setMode} label="Earn action" />
      <div className="mt-5">
        {!unlocked ? (
          <div>
            <p className="text-[14px] leading-6 text-muted">Unlock Earn to use your private USDC and shares. Your wallet asks for a signature once for each.</p>
            <Button variant="dark" className="mt-4 w-full" icon="unlock" loading={unlocking} onClick={() => void onUnlock()}>Unlock Earn</Button>
          </div>
        ) : mode === "Deposit" ? (
          <DepositFlow subject={subject} stats={stats} />
        ) : (
          <WithdrawFlow stats={stats} />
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

function DepositFlow({ subject, stats }: { subject: string; stats?: EarnStats }) {
  const { signer, wallets } = useSession();
  const acct = useAccountInfo(subject);
  const pv = usePrivateView(USDC_T.contract).data;
  const sv = usePrivateView(EARN_T.contract).data;
  const [step, setStep] = useState(0);
  const [wrapAmt, setWrapAmt] = useState("");
  const [amt, setAmt] = useState("");
  const { busy, err, ok, run } = useRun();
  const w = wallets[USDC_T.contract], sw = wallets[EARN_T.contract];
  const funded = !!acct.data?.funded;
  const line = acct.data?.balances.find((b) => b.code === "USDC" && b.issuer === EARN.usdcIssuer);
  const pub = line ? BigInt(line.amount) : 0n;
  const wrap = parseAmount(wrapAmt), amount = parseAmount(amt);
  const estShares = amount && stats ? (Number(amount) / 1e7) * 0.9974 / stats.sharePrice : null;

  return (
    <div>
      <Stepper steps={["Get USDC", "Make private", "Deposit"]} at={step} onPick={setStep} />
      <div className="mt-5 space-y-4">
        {step === 0 && (
          <>
            <ul className="space-y-2">
              <Check done={funded} label="Account has test XLM">
                <span className="text-[12px] text-muted">Use the faucet on Assets</span>
              </Check>
              <Check done={!!line} label="USDC added to your account">
                <Button size="sm" loading={busy === "trust"} disabled={!funded || !signer} onClick={() => void run("trust", async () => { await addUsdcTrustline(signer!); await acct.refetch(); return "USDC added to your account."; })}>Add</Button>
              </Check>
            </ul>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-4 py-3 ring-1 ring-inset ring-ink/[0.06]">
              <span className="flex min-w-0 items-center gap-2.5"><TokenLogo symbol="USDC" size={26} /><span className="truncate text-[14px] tabular-nums">{fmtAmount(pub)} USDC</span></span>
              <Button size="sm" icon="faucet" loading={busy === "faucet"} disabled={!line} onClick={() => void run("faucet", async () => { await claimEarnFaucet(subject); await acct.refetch(); return "100 test USDC is on its way."; })}>Get 100 USDC</Button>
            </div>
            <Button variant="dark" className="w-full" iconRight="arrow-right" onClick={() => setStep(1)}>Next</Button>
          </>
        )}
        {step === 1 && (
          <>
            {pv && !pv.registered ? (
              <ul className="space-y-2">
                <Check done={false} label="Set up private USDC">
                  <Button size="sm" loading={busy === "reg"} onClick={() => void run("reg", async () => { await w!.register(); return "Private USDC is set up."; })}>Set up</Button>
                </Check>
              </ul>
            ) : (
              <>
                <AmountWell label="USDC to make private" value={wrapAmt} onChange={setWrapAmt} suffix={<TokenLogo symbol="USDC" size={26} />}
                  hint={"Public balance: " + fmtAmount(pub) + " USDC"} max={pub > 0n ? () => setWrapAmt(toInput(pub)) : undefined} />
                <Button variant="dark" className="w-full" icon="shield" disabled={!wrap || wrap > pub} loading={busy === "wrap"}
                  onClick={() => void run("wrap", async (set) => { set("wrap"); await w!.shield(wrap!); await w!.merge(); setWrapAmt(""); return "Your USDC is private now."; })}>Make private</Button>
                <div className="flex items-center justify-between gap-3 text-[13px] text-muted">
                  <span className="truncate">Private USDC: {pv ? fmtAmount(pv.spendable) : "…"} spendable{pv && pv.pending > 0n ? ", " + fmtAmount(pv.pending) + " arriving" : ""}</span>
                  {pv && pv.pending > 0n && <Button size="sm" icon="merge" loading={busy === "merge"} onClick={() => void run("merge", async () => { await w!.merge(); return "Moved to spendable."; })}>Move to spendable</Button>}
                </div>
              </>
            )}
            <div className="flex gap-2">
              <Button className="flex-1" icon="arrow-left" onClick={() => setStep(0)}>Back</Button>
              <Button variant="dark" className="flex-1" iconRight="arrow-right" onClick={() => setStep(2)}>Next</Button>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            {sv && !sv.registered && (
              <ul className="space-y-2">
                <Check done={false} label="Set up private shares (cEARN)">
                  <Button size="sm" loading={busy === "reg2"} onClick={() => void run("reg2", async () => { await sw!.register(); return "You can receive shares now."; })}>Set up</Button>
                </Check>
              </ul>
            )}
            <AmountWell label="Private USDC to deposit" value={amt} onChange={setAmt} suffix={<TokenLogo symbol="cUSDC" size={26} />}
              hint={pv ? "Spendable: " + fmtAmount(pv.spendable) + " USDC" + (estShares ? " · about " + estShares.toFixed(4) + " shares" : "") : undefined}
              max={pv && pv.spendable > 0n ? () => setAmt(toInput(pv.spendable)) : undefined} />
            {amount !== null && amount < MIN_DEPOSIT && <p className="text-[12px] text-muted">The smallest deposit is 1 USDC.</p>}
            <Button variant="dark" className="w-full" icon="deposit" disabled={!amount || amount < MIN_DEPOSIT || !pv || amount > pv.spendable || (sv ? !sv.registered : true)} loading={busy?.startsWith("dep") || (!!busy && busy.endsWith("…"))}
              onClick={() => void run("dep", async (set) => { await submitEarn(signer!, w!, "deposit", amount!, set); setAmt(""); return "Deposit sent. Follow it below."; })}>Deposit</Button>
            <Button className="w-full" icon="arrow-left" onClick={() => setStep(1)}>Back</Button>
          </>
        )}
        {busy?.endsWith("…") && <p className="text-[13px] text-muted">{busy}</p>}
        {err && <StatusNote tone="err">{err}</StatusNote>}
        {ok && <StatusNote tone="ok">{ok}</StatusNote>}
      </div>
    </div>
  );
}

function WithdrawFlow({ stats }: { stats?: EarnStats }) {
  const { signer, wallets } = useSession();
  const sv = usePrivateView(EARN_T.contract).data;
  const [amt, setAmt] = useState("");
  const { busy, err, ok, run } = useRun();
  const sw = wallets[EARN_T.contract];
  const amount = parseAmount(amt);
  const est = amount && stats ? (Number(amount) / 1e7) * stats.sharePrice * 0.9974 : null;
  return (
    <div className="space-y-4">
      <p className="text-[13px] leading-5 text-muted">Send your shares back. Earn takes your part out of the vault, bridges it to Stellar and sends you private USDC.</p>
      <AmountWell label="Shares to withdraw" value={amt} onChange={setAmt} suffix={<span className="pr-2 text-[14px] text-muted">cEARN</span>}
        hint={sv ? "Spendable: " + fmtAmount(sv.spendable) + " cEARN" + (est ? " · about " + est.toFixed(4) + " USDC" : "") : undefined}
        max={sv && sv.spendable > 0n ? () => setAmt(toInput(sv.spendable)) : undefined} />
      {sv && sv.pending > 0n && (
        <div className="flex items-center justify-between gap-3 text-[13px] text-muted">
          <span className="truncate">{fmtAmount(sv.pending)} shares arriving</span>
          <Button size="sm" icon="merge" loading={busy === "merge"} onClick={() => void run("merge", async () => { await sw!.merge(); return "Moved to spendable."; })}>Move to spendable</Button>
        </div>
      )}
      <Button variant="dark" className="w-full" icon="receive" disabled={!amount || !sv || amount > sv.spendable} loading={!!busy && busy !== "merge"}
        onClick={() => void run("wd", async (set) => { await submitEarn(signer!, sw!, "redeem", amount!, set); setAmt(""); return "Withdrawal sent. Follow it below."; })}>Withdraw</Button>
      {busy?.endsWith("…") && <p className="text-[13px] text-muted">{busy}</p>}
      {err && <StatusNote tone="err">{err}</StatusNote>}
      {ok && <StatusNote tone="ok">{ok}</StatusNote>}
    </div>
  );
}

/* ───────────── Requests ───────────── */

const BADGE: Record<string, { label: string; tone: "neutral" | "green" | "amber" | "red" | "blue" }> = {
  submitted: { label: "Checking", tone: "blue" }, batched: { label: "Batched", tone: "blue" }, unwrapped: { label: "Unwrapped", tone: "blue" },
  out_of_vault: { label: "Out of vault", tone: "blue" }, bridging: { label: "Bridging", tone: "amber" }, in_vault: { label: "In vault", tone: "blue" },
  done: { label: "Done", tone: "green" }, rejected: { label: "Not accepted", tone: "red" },
};

function stages(r: EarnRequest): { label: string; state: LiveState; step?: EarnStep }[] {
  const order = EARN_STEPS[r.kind];
  let first = true;
  return order.map((o) => {
    const step = r.steps.find((s) => s.s === o.s);
    if (step || r.status === "done") return { label: o.label, state: "done" as const, step };
    if (first) { first = false; return { label: o.label, state: r.status === "rejected" ? ("fail" as const) : ("now" as const) }; }
    return { label: o.label, state: "wait" as const };
  });
}

function Requests({ requests }: { requests: EarnRequest[] }) {
  const p = usePaged(requests, 8);
  const [open, setOpen] = useState<string | null>(null);
  const sel = requests.find((r) => r.id === open) ?? null;
  return (
    <Card className="overflow-hidden">
      <div className="px-5 pt-5 pb-3 text-[18px] tracking-[-0.03em]">Your deposits and withdrawals</div>
      {requests.length === 0 ? (
        <Empty title="Nothing here yet" text="Each deposit and withdrawal shows up here with its progress: batched, unwrapped, bridging and in the vault." />
      ) : (
        <ul className="divide-y divide-ink/[0.06] border-t border-ink/[0.06]">
          {p.rows.map((r) => <Row key={r.id} r={r} onOpen={() => setOpen(r.id)} />)}
        </ul>
      )}
      <Pager {...p} label="Earn requests" />
      {sel && <Detail r={sel} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function useAmounts(r: EarnRequest) {
  const { wallets } = useSession();
  const inW = wallets[r.kind === "deposit" ? USDC_T.contract : EARN_T.contract];
  const outW = wallets[r.kind === "deposit" ? EARN_T.contract : USDC_T.contract];
  return { sent: openAmount(inW, r.seal), got: openAmount(outW, r.payoutSeal) };
}
const unitIn = (k: EarnKind) => (k === "deposit" ? "USDC" : "cEARN");
const unitOut = (k: EarnKind) => (k === "deposit" ? "cEARN" : "USDC");

function Row({ r, onOpen }: { r: EarnRequest; onOpen: () => void }) {
  const { sent } = useAmounts(r);
  const b = BADGE[r.status] ?? BADGE.submitted!;
  return (
    <li>
      <button type="button" onClick={onOpen} className="grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-5 py-3 text-left hover:bg-ink/[0.02] sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.3fr)_auto_auto]">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-surface ring-1 ring-inset ring-ink/[0.06]"><Icon name={r.kind === "deposit" ? "deposit" : "receive"} size={16} /></span>
        <span className="min-w-0">
          <span className="block truncate text-[14px]">{r.kind === "deposit" ? "Deposit" : "Withdraw"} {sent !== null ? fmtAmount(sent) + " " + unitIn(r.kind) : "· amount locked"}</span>
          <span className="block truncate text-[12px] text-muted">{time(r.createdAt)}</span>
        </span>
        <span className="hidden min-w-0 sm:block"><ProgressBars stages={stages(r)} /></span>
        <Badge tone={b.tone}>{b.label}</Badge>
        <Icon name="arrow-right" size={16} className="hidden text-ink/35 sm:block" />
      </button>
    </li>
  );
}

function TxA({ tx, chain }: { tx: string; chain?: "sepolia" }) {
  const href = chain === "sepolia" ? SEPOLIA_EXPLORER + "/tx/" + tx : txUrl(tx);
  return (
    <a href={href} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 underline decoration-ink/20 underline-offset-2 hover:text-ink">
      <span className="truncate font-mono">{tx.slice(0, 10)}…{tx.slice(-6)}</span><Icon name="external" size={12} />
    </a>
  );
}

function Detail({ r, onClose }: { r: EarnRequest; onClose: () => void }) {
  const { sent, got } = useAmounts(r);
  const st = stages(r);
  const first = r.steps.find((s) => s.s === "submitted");
  const done = r.steps.find((s) => s.s === "done");
  const WHERE: Record<string, string> = {
    batched: "Grouped with other requests into one batch.", unwrapped: "The batch total left the private USDC pool on Stellar.",
    out_of_vault: "Your part came out of the Morpho vault on Sepolia.", bridging: "Routing through NEAR Intents between Stellar and Ethereum Sepolia.",
    in_vault: "Deposited into the Coffer Earn USDC vault on Morpho.", done: "USDC is back in your private balance.",
  };
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={r.kind === "deposit" ? "Deposit" : "Withdrawal"}>
      <div className="mb-4 grid grid-cols-2 gap-3">
        <div className="min-w-0 rounded-2xl bg-well p-3"><div className="text-[12px] text-muted">You sent</div><div className="truncate text-[15px] tabular-nums">{sent !== null ? fmtAmount(sent) + " " + unitIn(r.kind) : "Locked"}</div></div>
        <div className="min-w-0 rounded-2xl bg-well p-3"><div className="text-[12px] text-muted">You got</div><div className="truncate text-[15px] tabular-nums">{got !== null ? fmtAmount(got) + " " + unitOut(r.kind) : r.status === "done" ? "Locked" : "Not yet"}</div></div>
      </div>
      <LiveSteps
        steps={[
          { label: "Private payment sent", state: "done", detail: first ? <span className="flex flex-wrap gap-x-2">{time(first.at)} <TxA tx={r.txHash} /></span> : undefined },
          ...st.map((s) => ({
            label: s.label, state: s.state,
            detail: s.step ? <span className="block">{WHERE[s.step.s]} <span className="flex flex-wrap gap-x-2">{time(s.step.at)} {s.step.tx && <TxA tx={s.step.tx} chain={s.step.chain} />}</span></span> : undefined,
          })),
          ...(r.kind === "deposit" ? [{ label: "Shares sent to you", state: (done ? "done" : "wait") as LiveState, detail: done ? <span className="flex flex-wrap gap-x-2">{time(done.at)} {done.tx && <TxA tx={done.tx} />}</span> : undefined }] : []),
        ]}
      />
      {r.note && <StatusNote tone={r.status === "rejected" ? "err" : "warn"} className="mt-4">{r.note}</StatusNote>}
      {r.status === "done" && <p className="mt-4 text-[13px] leading-5 text-muted">It arrives as a pending private balance. Use Move to spendable before you use it.</p>}
    </Modal>
  );
}
