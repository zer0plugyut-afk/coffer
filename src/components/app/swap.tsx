"use client";
import { ConnectModal } from "./connect";

import { useMemo, useState, type MouseEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DEFAULT_TOKENS, fmtAmount, parseAmount, tokenByContract, type TokenInfo } from "@/lib/config";
import { friendlyError, type CofferWallet } from "@/lib/client/engine";
import { useAccountInfo, usePrivateViews, useSession } from "@/lib/client/session";
import {
  acceptQuote, cancelIntent, declineIntent, postIntent, quoteIntent, readIntent, readQuote, readyMakers, settleSwap, type SwapsResponse,
} from "@/lib/client/swap";
import type { Swap } from "@/lib/swap-core";
import { AmountWell, Field, LiveSteps, Modal, ProgressBars, Stepper, type LiveState } from "../kite/extra";
import { Icon } from "../kite/icons";
import { KiteSelect } from "../kite/select";
import { Badge, Button, Card, Empty, PageTitle, Pager, Segmented, StatusNote, usePaged } from "../kite/ui";
import { Addr, TxLink } from "./bits";
import { fmtUsd, usePrices } from "./portfolio";
import { TokenLogo, TokenPicker } from "./token-ui";
import { RollingNumber, SlidingPill, useSlidingIndicator } from "../motion";

const STATUS: Record<Swap["status"], { label: string; tone: "neutral" | "green" | "red" | "blue" }> = {
  posted: { label: "Waiting for quote", tone: "neutral" },
  quoted: { label: "Quote ready", tone: "blue" },
  accepted: { label: "Accepted", tone: "blue" },
  settling: { label: "Settling", tone: "blue" },
  settled: { label: "Settled", tone: "green" },
  declined: { label: "Declined", tone: "red" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  expired: { label: "Expired", tone: "neutral" },
};

const EXPIRY = [
  { value: "15", label: "15 minutes" },
  { value: "60", label: "1 hour" },
  { value: "240", label: "4 hours" },
  { value: "1440", label: "24 hours" },
];
const QUOTE_FOR = [
  { value: "2", label: "2 minutes" },
  { value: "10", label: "10 minutes" },
  { value: "30", label: "30 minutes" },
  { value: "60", label: "1 hour" },
];

const sym = (c: string) => tokenByContract(c).symbol;
const time = (ms: number) => new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function useSwaps(address: string | null) {
  return useQuery({
    queryKey: ["swaps", address],
    queryFn: async () => {
      const r = await fetch(`/api/swaps${address ? `?address=${address}` : ""}`, { cache: "no-store" });
      if (!r.ok) throw new Error("Couldn't load swaps");
      return (await r.json()) as SwapsResponse;
    },
    refetchInterval: 8_000,
  });
}

/** Market rate: how many units of `b` one unit of `a` is worth, from Coffer's price feed. */
function useRate(a: TokenInfo, b: TokenInfo): number | null {
  const p = usePrices().data?.prices;
  const pa = p?.[a.underlyingSymbol]?.usd, pb = p?.[b.underlyingSymbol]?.usd;
  return pa && pb ? pa / pb : null;
}
const fmtRate = (n: number) => n.toLocaleString("en-US", { maximumSignificantDigits: 6 });
const toUnits = (n: number) => BigInt(Math.max(0, Math.floor(n * 1e7)));

/* ───────────── Page ───────────── */

export function SwapView({ subject }: { subject: string }) {
  const { data } = useSwaps(subject);
  const isMaker = !!data?.isMaker;
  const [tab, setTab] = useState<"My swaps" | "Maker desk">("My swaps");
  const [help, setHelp] = useState(false);
  const view = isMaker ? tab : "My swaps";
  return (
    <div className="pt-8">
      <PageTitle actions={<Button size="sm" icon="info" onClick={() => setHelp(true)}>How it works</Button>}>Swap</PageTitle>
      {isMaker && (
        <div className="mb-5">
          <Segmented options={["My swaps", "Maker desk"] as const} value={tab} onChange={setTab} label="Swap view" />
        </div>
      )}
      {view === "My swaps" ? (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
          <NewRequest subject={subject} makers={data?.makers ?? []} isMaker={isMaker} />
          <SwapList title="My swaps" swaps={data?.asTaker ?? []} me={subject} role="taker" empty="Your swap requests show up here, with every step from posted to settled." />
        </div>
      ) : (
        <SwapList title="Incoming requests" swaps={data?.asMaker ?? []} me={subject} role="maker" empty="New swap requests that are shared with you show up here." />
      )}
      <Modal open={help} onOpenChange={setHelp} title="How swaps work" wide>
        <LiveSteps
          steps={[
            { label: "You post a request", state: "done", detail: "Pick what you sell, what you want and your minimum. The amounts are locked so only you and the market maker can read them." },
            { label: "The market maker quotes", state: "done", detail: "Coffer's market maker bot reads your request and quotes it at the live price. Quotes arrive in seconds." },
            { label: "You accept or cancel", state: "done", detail: "Coffer checks the maker's payment on your device. If it covers your minimum, you sign your side." },
            { label: "Both sides settle together", state: "done", detail: "The bot settles as soon as you accept. Both payments land in one Stellar transaction, or neither does." },
          ]}
        />
        <p className="mt-4 text-[13px] leading-5 text-muted">Requests and quotes run out of time on their own. Don&apos;t move the token you&apos;re selling while a swap is waiting to settle.</p>
        <div className="mt-4"><Button size="sm" href="/docs/swap" iconRight="arrow-right">Read the Swap guide</Button></div>
      </Modal>
    </div>
  );
}

/* ───────────── New request (swap card, styled after Tidepool's swap) ───────────── */

const SLIPPAGE = ["0.5", "1", "2", "5"] as const;
type Slip = (typeof SLIPPAGE)[number];
const plain = (v: bigint) => (Number(v) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 7, useGrouping: false });

function NewRequest({ subject, makers, isMaker }: { subject: string; makers: string[]; isMaker: boolean }) {
  const { signer, wallets, unlockToken } = useSession();
  const qc = useQueryClient();
  const acct = useAccountInfo(subject);
  const views = usePrivateViews().data ?? {};
  const prices = usePrices().data?.prices;
  const [view, setView] = useState<"main" | "sell" | "get" | "settings">("main");
  const [a, setA] = useState(DEFAULT_TOKENS[1]?.contract ?? DEFAULT_TOKENS[0]!.contract);
  const [b, setB] = useState(DEFAULT_TOKENS[0]!.contract);
  const [amt, setAmt] = useState("");
  const [slip, setSlip] = useState<Slip>("1");
  const [exp, setExp] = useState("60");
  const [spin, setSpin] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const ta = tokenByContract(a), tb = tokenByContract(b);
  const rate = useRate(ta, tb);
  const amount = parseAmount(amt);
  const fair = rate && amount ? toUnits((Number(amount) / 1e7) * rate) : null;
  const minimum = fair ? (fair * BigInt(Math.round((100 - Number(slip)) * 100))) / 10_000n : null;
  const reg = (c: string) => acct.data?.confidential.find((x) => x.token === c)?.registered;
  const spendable = views[a]?.spendable;
  const insufficient = spendable !== undefined && !!amount && amount > spendable;
  const usd = (t: TokenInfo, v: bigint | null) => {
    const p = prices?.[t.underlyingSymbol]?.usd;
    return p && v ? fmtUsd((Number(v) / 1e7) * p) : "$0.00";
  };

  if (isMaker) return <Card className="p-6"><p className="text-[14px] leading-6 text-muted">This account is a market maker. Use the Maker desk to quote requests. Post your own requests from another account.</p></Card>;

  const choose = (side: "sell" | "get", v: string) => {
    if (side === "sell") { if (v === b) setB(a); setA(v); } else { if (v === a) setA(b); setB(v); }
    setView("main");
  };
  const flip = () => { setA(b); setB(a); setSpin((s) => !s); };

  async function post() {
    if (!signer || !amount || !minimum) return;
    setErr(null);
    setDone(false);
    try {
      setBusy("Opening your wallet…");
      const sell = wallets[a] ?? (await unlockToken(a));
      if (!sell) throw new Error("Unlock your wallet first.");
      setBusy("Checking market makers…");
      const ready = await readyMakers(a, makers);
      if (!ready.length) throw new Error("No market maker is ready for this token yet.");
      setBusy("Locking the amounts and signing…");
      await postIntent(signer, sell, b, amount, minimum, Date.now() + Number(exp) * 60_000, ready);
      await qc.invalidateQueries({ queryKey: ["swaps"] });
      setDone(true);
      setAmt("");
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  const blockers: string[] = [];
  if (reg(a) === false) blockers.push(`Set up your private ${ta.symbol} balance first (Assets page).`);
  if (reg(b) === false) blockers.push(`Set up your private ${tb.symbol} balance so you can receive it (Assets page).`);
  if (!makers.length) blockers.push("No market maker is online for Coffer yet.");
  const cta = !amount ? "Enter an amount" : insufficient ? `Not enough ${ta.symbol}` : !fair ? "Waiting for prices…" : "Post swap request";

  return (
    <div className="relative overflow-hidden rounded-[28px] bg-well p-3.5 shadow-[0_18px_40px_-24px_rgba(0,0,0,0.35)] ring-1 ring-inset ring-ink/[0.06] sm:p-[18px]">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[120px] bg-gradient-to-b from-pill-blue-bg to-transparent" />
      <div className="relative">
        {view === "sell" || view === "get" ? (
          <SwapTokenList side={view} selected={view === "sell" ? a : b} views={views} onBack={() => setView("main")} onPick={(v) => choose(view, v)} />
        ) : view === "settings" ? (
          <>
            <CardHead title="Settings" sub="For this swap request" onBack={() => setView("main")} />
            <div className="grid gap-4 rounded-[20px] bg-surface p-4 ring-1 ring-inset ring-ink/[0.07]">
              <div>
                <div className="mb-2 text-[12px] font-semibold uppercase tracking-[0.05em] text-muted">Price protection</div>
                <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Price protection">
                  <SlippageChips slip={slip} setSlip={setSlip} />
                </div>
                <p className="mt-2 text-[12px] leading-5 text-muted">Your minimum is the market amount minus this much. Quotes below it can&apos;t be accepted.</p>
              </div>
              <div>
                <div className="mb-2 text-[12px] font-semibold uppercase tracking-[0.05em] text-muted">Request stays open for</div>
                <KiteSelect value={exp} onChange={setExp} options={EXPIRY} label="Request expiry" className="w-full" />
              </div>
            </div>
            <Button variant="dark" className="mt-3 w-full" onClick={() => setView("main")}>Done</Button>
          </>
        ) : (
          <>
            <div className="mb-3.5 flex min-h-10 items-center justify-between gap-2.5">
              <div className="grid min-w-0 flex-1 leading-[1.15]">
                <span className="text-[19px] tracking-[-0.03em]">Swap</span>
                <span className="truncate text-[12px] text-muted">Private RFQ · quotes arrive in seconds</span>
              </div>
              <button type="button" aria-label="Swap settings" onClick={() => setView("settings")} className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full text-ink/70 transition-colors hover:bg-surface hover:text-ink">
                <Icon name="settings" size={21} />
              </button>
            </div>
            <div className="relative grid gap-2">
              <SwapBox label="You sell" sub={usd(ta, amount)}
                right={spendable !== undefined ? (
                  <span className="inline-flex items-center gap-2 text-[12px] font-semibold normal-case tracking-normal">
                    <span className="truncate">Balance {fmtAmount(spendable)}</span>
                    <button type="button" onClick={() => setAmt(plain(spendable))} className="cursor-pointer rounded-full bg-pill-blue-bg px-2 py-0.5 text-[10.5px] font-bold tracking-[0.04em] text-pill-blue hover:brightness-95">MAX</button>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[12px] font-medium normal-case tracking-normal">
                    <Icon name="lock" size={12} /> Locked
                    <UnlockEye token={a} />
                  </span>
                )}>
                <input inputMode="decimal" autoComplete="off" placeholder="0" aria-label="Amount to sell" value={amt}
                  onChange={(e) => { const v = e.target.value.replace(",", "."); if (/^\d*\.?\d*$/.test(v)) { setAmt(v); setDone(false); } }}
                  className="w-full min-w-0 flex-1 bg-transparent p-0 text-[28px] tracking-[-0.04em] tabular-nums text-ink outline-none placeholder:text-ink/25 sm:text-[34px]" />
                <SwapTokenButton token={ta} label="Token to sell" onClick={() => setView("sell")} />
              </SwapBox>
              <button type="button" onClick={flip} aria-label="Swap direction"
                className="absolute left-1/2 top-1/2 z-10 grid h-9 w-9 cursor-pointer place-items-center rounded-full bg-pill-blue text-paper shadow-[0_0_0_5px_var(--color-well),0_6px_14px_-4px_var(--color-pill-blue-bg)] transition-transform duration-500 hover:scale-[1.08]"
                style={{ transform: `translate(-50%, -50%) rotate(${spin ? 180 : 0}deg)` }}>
                <Icon name="flip" size={16} />
              </button>
              <SwapBox label="You receive" sub={fair ? `${usd(tb, fair)} at market` : usd(tb, null)}
                right={views[b]?.spendable !== undefined ? <span className="text-[12px] font-semibold normal-case tracking-normal">Balance {fmtAmount(views[b]!.spendable)}</span> : (
                  <span className="inline-flex items-center gap-1 text-[12px] font-medium normal-case tracking-normal">
                    <Icon name="lock" size={12} /> Locked
                    <UnlockEye token={b} />
                  </span>
                )}>
                {fair ? (
                  <output aria-label="Estimated amount to receive" className="block w-full min-w-0 flex-1 truncate text-[28px] leading-[1.15] tracking-[-0.04em] tabular-nums text-ink sm:text-[34px]">
                    <RollingNumber value={plain(fair)} />
                  </output>
                ) : (
                  <input readOnly tabIndex={-1} placeholder="0" aria-label="Estimated amount to receive" value=""
                    className="pointer-events-none w-full min-w-0 flex-1 bg-transparent p-0 text-[28px] tracking-[-0.04em] tabular-nums text-ink outline-none placeholder:text-ink/25 sm:text-[34px]" />
                )}
                <SwapTokenButton token={tb} label="Token to receive" onClick={() => setView("get")} />
              </SwapBox>
            </div>
            <div className="mt-2 grid gap-1 rounded-[20px] bg-surface px-4 py-3 text-[13px] ring-1 ring-inset ring-ink/[0.07]">
              <Row k="Market price" v={rate ? <span className="tabular-nums">1 {ta.symbol} ≈ {fmtRate(rate)} {tb.symbol}</span> : "—"} />
              <Row k={`Minimum received (−${slip}%)`} v={minimum ? <Amt v={minimum} c={b} /> : "—"} />
              <Row k="Request open for" v={EXPIRY.find((x) => x.value === exp)?.label ?? ""} />
              <Row k="Quote" v={<span className="inline-flex items-center gap-1.5"><Icon name="clock" size={14} /> Arrives in seconds</span>} />
            </div>
            <p className="mt-3 flex gap-2 px-1 text-[12px] leading-5 text-muted"><Icon name="lock" size={14} className="mt-0.5 shrink-0" /> The amounts are locked on your device so only you and the market maker can read them. Coffer&apos;s market maker quotes every request in seconds and settles as soon as you accept.</p>
            <div className="mt-3 space-y-2">
              {blockers.map((x) => <StatusNote key={x} tone="warn">{x}</StatusNote>)}
              {err && <StatusNote tone="err">{err}</StatusNote>}
              {done && !err && <StatusNote tone="ok">Request posted. The quote shows up in My swaps in a few seconds.</StatusNote>}
            </div>
            <Button variant="dark" size="lg" className="mt-3 w-full" icon={busy ? undefined : "swap"} loading={!!busy}
              disabled={!!signer && (!amount || !minimum || insufficient || blockers.length > 0)} onClick={() => (signer ? void post() : setConnectOpen(true))}>{busy ?? (!signer ? "Connect wallet to swap" : cta)}</Button>
            <ConnectModal open={connectOpen} onOpenChange={setConnectOpen} />
          </>
        )}
      </div>
    </div>
  );
}

/** Eye button that decrypts one locked private balance in place, using the same unlock as the wallet page. */
function UnlockEye({ token }: { token: string }) {
  const { signer, wallets, unlockToken } = useSession();
  const [busy, setBusy] = useState(false);
  const go = async (e: MouseEvent) => {
    e.stopPropagation();
    setBusy(true);
    try { await unlockToken(token); } finally { setBusy(false); }
  };
  return (
    <button type="button" onClick={(e) => void go(e)} disabled={busy || !signer} aria-label={busy ? "Unlocking balance" : "Unlock balance"} title="Unlock balance"
      className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-full text-pill-blue transition-colors hover:bg-pill-blue-bg disabled:cursor-default">
      {busy ? <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" /> : <Icon name="eye" size={15} />}
    </button>
  );
}

function CardHead({ title, sub, onBack }: { title: string; sub?: string; onBack: () => void }) {
  return (
    <div className="mb-3.5 flex min-h-10 items-center gap-2.5">
      <button type="button" aria-label="Back" onClick={onBack} className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-full text-ink/70 transition-colors hover:bg-surface hover:text-ink"><Icon name="arrow-left" size={19} /></button>
      <div className="grid min-w-0 flex-1 leading-[1.15]">
        <span className="text-[19px] tracking-[-0.03em]">{title}</span>
        {sub && <span className="truncate text-[12px] text-muted">{sub}</span>}
      </div>
    </div>
  );
}

function SlippageChips({ slip, setSlip }: { slip: Slip; setSlip: (s: Slip) => void }) {
  const ref = useSlidingIndicator<HTMLDivElement>([slip]);
  return (
    <div ref={ref} className="relative grid grid-cols-4 gap-1.5" role="group" aria-label="Price protection">
      <SlidingPill className="rounded-full bg-ink" />
      {SLIPPAGE.map((s) => (
        <button key={s} type="button" onClick={() => setSlip(s)} aria-pressed={slip === s} data-active={slip === s ? "true" : undefined}
          className={`press relative z-10 h-10 cursor-pointer rounded-full text-[14px] tabular-nums transition-[transform,color] ${slip === s ? "text-on-ink" : "bg-well text-ink/75 hover:bg-well-2"}`}>{s}%</button>
      ))}
    </div>
  );
}

function SwapBox({ label, right, sub, children }: { label: string; right?: React.ReactNode; sub: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-[3px] rounded-[20px] bg-surface px-4 pb-3 pt-3.5 shadow-[0_6px_18px_-12px_rgba(0,0,0,0.25)] ring-1 ring-inset ring-ink/[0.07] transition-shadow focus-within:ring-[1.5px] focus-within:ring-pill-blue/50">
      <div className="flex min-h-[22px] items-center justify-between gap-2 text-[12px] font-semibold uppercase tracking-[0.05em] text-muted">
        <span className="shrink-0">{label}</span>
        <span className="min-w-0 truncate">{right}</span>
      </div>
      <div className="flex min-h-[52px] items-center gap-2.5">{children}</div>
      <div className="min-h-[18px] text-[12.5px] text-muted tabular-nums">≈ {sub}</div>
    </div>
  );
}

function SwapTokenButton({ token, label, onClick }: { token: TokenInfo; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={`${label}: ${token.symbol}. Change`}
      className="ml-auto inline-flex h-[46px] max-w-[52%] shrink-0 cursor-pointer items-center gap-2 rounded-full bg-well pl-1.5 pr-3 text-[15px] text-ink ring-1 ring-inset ring-ink/[0.07] transition-[background-color,transform] duration-200 hover:-translate-y-px hover:bg-well-2">
      <TokenLogo symbol={token.symbol} size={32} />
      <span className="grid min-w-0 text-left leading-[1.1]">
        <span className="truncate">{token.symbol}</span>
        <small className="truncate text-[10.5px] text-muted">{tokenNote(token)}</small>
      </span>
      <Icon name="caret" size={14} className="shrink-0" />
    </button>
  );
}

/** Short line under a token: what backs it. */
function tokenNote(t: TokenInfo) {
  if (t.issuer) return `Test ${t.underlyingSymbol}`;
  return t.underlyingSymbol === "XLM" ? "Stellar XLM" : `Test ${t.underlyingSymbol}`;
}

function SwapTokenList({ side, selected, views, onBack, onPick }: { side: "sell" | "get"; selected: string; views: Record<string, { spendable: bigint } | undefined>; onBack: () => void; onPick: (contract: string) => void }) {
  const [q, setQ] = useState("");
  const list = DEFAULT_TOKENS.filter((t) => `${t.symbol} ${t.name} ${t.underlyingSymbol}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <CardHead title="Select a token" sub={side === "sell" ? "You sell" : "You receive"} onBack={onBack} />
      <label className="mb-2 flex h-11 items-center gap-2 rounded-full bg-surface px-4 ring-1 ring-inset ring-ink/[0.07] focus-within:ring-[1.5px] focus-within:ring-pill-blue/50">
        <Icon name="search" size={16} className="shrink-0 text-muted" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tokens" aria-label="Search tokens" className="w-full min-w-0 bg-transparent text-[14px] outline-none placeholder:text-muted" />
      </label>
      <div className="grid gap-0.5" role="listbox" aria-label="Tokens">
        {list.map((t) => {
          const v = views[t.contract]?.spendable;
          const on = t.contract === selected;
          return (
            <div key={t.contract} className={`flex w-full items-center rounded-[14px] transition-colors ${on ? "bg-surface ring-1 ring-inset ring-ink/[0.07]" : "hover:bg-surface"}`}>
            <button type="button" role="option" aria-selected={on} onClick={() => onPick(t.contract)}
              className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[14px] px-2.5 py-2 text-left">
              <TokenLogo symbol={t.symbol} size={36} />
              <span className="grid min-w-0 flex-1 leading-[1.2]">
                <span className="text-[15px]">{t.symbol}</span>
                <small className="truncate text-[11.5px] text-muted">{t.name}</small>
              </span>
              {v !== undefined && <span className="shrink-0 text-right text-[12.5px] tabular-nums text-ink/80">{fmtAmount(v)}</span>}
              {on && <Icon name="check" size={16} className="shrink-0" />}
            </button>
            {v === undefined && (
              <span className="inline-flex shrink-0 items-center gap-1 pr-2 text-[12.5px] text-muted">
                <Icon name="lock" size={12} /> Locked
                <UnlockEye token={t.contract} />
              </span>
            )}
            </div>
          );
        })}
        {!list.length && <p className="px-3 py-6 text-center text-[13px] text-muted">No token matches “{q}”.</p>}
      </div>
    </>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return <div className="flex items-center justify-between gap-3 py-1"><span className="text-muted">{k}</span><span className="min-w-0 truncate text-right">{v}</span></div>;
}
function Amt({ v, c }: { v: bigint | null | undefined; c: string }) {
  const s = sym(c);
  return <span className="inline-flex min-w-0 items-center gap-1.5 tabular-nums"><TokenLogo symbol={s} size={16} /><span className="truncate">{v === null || v === undefined ? "Locked" : fmtAmount(v)} {s}</span></span>;
}

/* ───────────── Lists ───────────── */

function useAmounts(s: Swap, me: string, wallets: Record<string, CofferWallet>) {
  return useMemo(() => ({ intent: readIntent(s, me, wallets[s.tokenA]), quote: readQuote(s, me, wallets[s.tokenB]) }), [s, me, wallets]);
}

function SwapList({ title, swaps, me, role, empty }: { title: string; swaps: Swap[]; me: string; role: "taker" | "maker"; empty: string }) {
  const { wallets, unlockToken, unlocking } = useSession();
  const p = usePaged(swaps, 8);
  const [open, setOpen] = useState<string | null>(null);
  const needed = [...new Set(swaps.flatMap((s) => [s.tokenA, s.tokenB]))].filter((t) => !wallets[t]);
  const sel = swaps.find((s) => s.id === open) ?? null;
  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-3">
        <div className="text-[18px] tracking-[-0.03em]">{title}</div>
        {needed.length > 0 && (
          <Button size="sm" icon="unlock" loading={unlocking} onClick={() => void (async () => { for (const t of needed) await unlockToken(t); })()}>Show amounts</Button>
        )}
      </div>
      {swaps.length === 0 ? (
        <Empty title="Nothing here yet" text={empty} />
      ) : (
        <ul className="divide-y divide-ink/[0.06] border-t border-ink/[0.06]">
          {p.rows.map((s) => <SwapRow key={s.id} s={s} me={me} role={role} onOpen={() => setOpen(s.id)} />)}
        </ul>
      )}
      <Pager {...p} label={title} />
      {sel && <SwapDetail s={sel} me={me} role={role} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function SwapRow({ s, me, role, onOpen }: { s: Swap; me: string; role: "taker" | "maker"; onOpen: () => void }) {
  const { wallets } = useSession();
  const { intent, quote } = useAmounts(s, me, wallets);
  const st = STATUS[s.status];
  const action = role === "taker" ? (s.status === "quoted" ? "Review quote" : null) : s.status === "posted" ? "Quote" : s.status === "accepted" ? "Settle" : null;
  return (
    <li>
      <button type="button" onClick={onOpen} className="grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-5 py-3 text-left hover:bg-ink/[0.02] sm:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,1fr)_auto_auto]">
        <span className="flex -space-x-2"><TokenLogo symbol={sym(s.tokenA)} size={28} /><TokenLogo symbol={sym(s.tokenB)} size={28} /></span>
        <span className="min-w-0">
          <span className="block truncate text-[14px]">{intent ? fmtAmount(intent.amount) : "Locked"} {sym(s.tokenA)} → {quote !== null ? fmtAmount(quote) : intent ? `≥ ${fmtAmount(intent.min)}` : "…"} {sym(s.tokenB)}</span>
          <span className="block truncate text-[12px] text-muted">{role === "maker" ? <>From <Addr value={s.taker} n={4} link={false} /></> : time(s.createdAt)}</span>
        </span>
        <span className="hidden min-w-0 sm:block"><MiniTimeline s={s} /></span>
        <Badge tone={st.tone}>{st.label}</Badge>
        <span className="hidden sm:block">{action ? <span className="rounded-full bg-ink px-3 py-1.5 text-[13px] text-on-ink">{action}</span> : <Icon name="arrow-right" size={16} className="text-ink/35" />}</span>
      </button>
    </li>
  );
}

function stages(s: Swap): { label: string; state: LiveState }[] {
  const order = ["posted", "quoted", "accepted", "settled"] as const;
  const reached = (k: string) => s.events.some((e) => e.s === k);
  const end = s.status === "declined" || s.status === "cancelled" || s.status === "expired";
  let failedOne = false;
  return order.map((k) => {
    const label = { posted: "Posted", quoted: "Quoted", accepted: "Accepted", settled: "Settled" }[k];
    if (s.status === "settled" || (reached(k) && !(k === "accepted" && s.status === "quoted"))) return { label, state: "done" };
    if (end && !failedOne) { failedOne = true; return { label, state: "fail" }; }
    if (!end && !failedOne) { failedOne = true; return { label, state: "now" }; }
    return { label, state: "wait" };
  });
}

function MiniTimeline({ s }: { s: Swap }) {
  return <ProgressBars stages={stages(s)} />;
}

/* ───────────── Detail + actions ───────────── */

const EVENT_TEXT: Record<string, string> = {
  posted: "Request posted", quoted: "Quote received", accepted: "Accepted and signed", settling: "Settling on Stellar", settled: "Settled",
  declined: "Declined by the market maker", cancelled: "Cancelled", expired: "Expired", failed: "Settlement didn't go through",
};

function SwapDetail({ s, me, role, onClose }: { s: Swap; me: string; role: "taker" | "maker"; onClose: () => void }) {
  const { signer, wallets, unlockToken } = useSession();
  const qc = useQueryClient();
  const { intent, quote } = useAmounts(s, me, wallets);
  const ta = tokenByContract(s.tokenA), tb = tokenByContract(s.tokenB);
  const rate = useRate(ta, tb);
  const [give, setGive] = useState("");
  const [valid, setValid] = useState("10");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const fair = rate && intent ? toUnits((Number(intent.amount) / 1e7) * rate) : null;
  const giveUnits = parseAmount(give);
  const below = quote !== null && intent ? quote < intent.min : false;

  async function run(label: string, f: () => Promise<unknown>) {
    setErr(null);
    setBusy(label);
    try {
      await f();
      await qc.invalidateQueries({ queryKey: ["swaps"] });
      await qc.invalidateQueries({ queryKey: ["private-all"] });
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }
  const w = async (t: string) => { const x = wallets[t] ?? (await unlockToken(t)); if (!x) throw new Error("Unlock your wallet first."); return x; };

  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={`${ta.symbol} → ${tb.symbol}`}>
      <div className="space-y-4">
        <div className="rounded-2xl bg-well p-4 text-[14px]">
          <Row k={role === "taker" ? "You sell" : "They sell"} v={<Amt v={intent?.amount} c={s.tokenA} />} />
          <Row k="Asking at least" v={<Amt v={intent?.min} c={s.tokenB} />} />
          {s.quoteSeals && <Row k={role === "taker" ? "Quote: you get" : "Your quote"} v={<Amt v={quote} c={s.tokenB} />} />}
          {rate && <Row k="Market price" v={<span className="tabular-nums">1 {ta.symbol} ≈ {fmtRate(rate)} {tb.symbol}</span>} />}
          {role === "maker" && <Row k="Requester" v={<Addr value={s.taker} n={6} />} />}
          {role === "taker" && s.maker && <Row k="Market maker" v={<Addr value={s.maker} n={6} />} />}
          <Row k="Open until" v={time(s.status === "posted" || !s.quoteExpiresAt ? s.expiresAt : Math.min(s.quoteExpiresAt, s.expiresAt))} />
        </div>

        <ol className="space-y-2">
          {s.events.map((e, i) => (
            <li key={i} className="flex items-center justify-between gap-3 text-[13px]">
              <span className="flex min-w-0 items-center gap-2">
                <Icon name={e.s === "settled" ? "check-circle" : e.s === "failed" || e.s === "declined" ? "x-circle" : e.s === "expired" ? "hourglass" : "clock"} size={15} className={e.s === "settled" ? "text-[#05a800]" : "text-ink/45"} />
                <span className="truncate">{EVENT_TEXT[e.s] ?? e.s}</span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-muted tabular-nums">{e.tx && <TxLink hash={e.tx} />}{time(e.at)}</span>
            </li>
          ))}
        </ol>
        {s.note && <StatusNote tone="warn">{s.note}</StatusNote>}
        {!intent && <Button size="sm" icon="unlock" onClick={() => void run("Opening…", async () => { await w(s.tokenA); await w(s.tokenB); })}>Show amounts</Button>}

        {role === "taker" && s.status === "quoted" && (
          <>
            {below && <StatusNote tone="warn">This quote is below your minimum, so it can&apos;t be accepted.</StatusNote>}
            <p className="text-[12px] leading-5 text-muted">Accepting checks the maker&apos;s payment on your device, makes your payment proof and asks your wallet to sign. Then the maker settles both sides together.</p>
            <div className="flex gap-2">
              <Button className="flex-1" icon="x" disabled={!!busy} onClick={() => void run("Cancelling…", () => cancelIntent(signer!, s))}>Cancel</Button>
              <Button variant="dark" className="flex-1" icon="handshake" loading={!!busy} disabled={below || !signer} onClick={() => void run("Checking and signing…", async () => acceptQuote(signer!, await w(s.tokenA), await w(s.tokenB), s))}>{busy ?? "Accept"}</Button>
            </div>
          </>
        )}
        {role === "taker" && s.status === "posted" && (
          <Button className="w-full" icon="x" loading={!!busy} onClick={() => void run("Cancelling…", () => cancelIntent(signer!, s))}>Cancel request</Button>
        )}
        {role === "taker" && s.status === "accepted" && <StatusNote tone="ok">Waiting for the market maker to settle. Don&apos;t move your {ta.symbol} until then.</StatusNote>}

        {role === "maker" && s.status === "posted" && (
          <>
            <AmountWell label={`${tb.symbol} you'll pay`} value={give} onChange={setGive} suffix={<TokenLogo symbol={tb.symbol} size={26} />}
              hint={fair !== null ? <>Market value ≈ {fmtAmount(fair)} {tb.symbol}. <button type="button" className="cursor-pointer underline" onClick={() => setGive((Number(fair) / 1e7).toString())}>Use market</button></> : undefined} />
            <Field label="Quote is good for"><KiteSelect value={valid} onChange={setValid} options={QUOTE_FOR} label="Quote time" className="w-full" /></Field>
            {intent && giveUnits !== null && giveUnits < intent.min && <StatusNote tone="warn">That&apos;s below the requester&apos;s minimum, so they won&apos;t be able to accept it.</StatusNote>}
            <div className="flex gap-2">
              <Button className="flex-1" icon="prohibit" disabled={!!busy} onClick={() => void run("Declining…", () => declineIntent(signer!, s))}>Decline</Button>
              <Button variant="dark" className="flex-1" icon="send" loading={!!busy} disabled={!giveUnits || !signer} onClick={() => void run("Making your payment proof…", async () => quoteIntent(signer!, await w(s.tokenB), s, giveUnits!, Number(valid) * 60_000))}>{busy ?? "Send quote"}</Button>
            </div>
          </>
        )}
        {role === "maker" && s.status === "quoted" && <StatusNote tone="ok">Quote sent. Waiting for the requester to accept.</StatusNote>}
        {role === "maker" && s.status === "accepted" && (
          <>
            <p className="text-[12px] leading-5 text-muted">Settling checks the requester&apos;s payment on your device, then asks your wallet to sign. Both payments land in one transaction.</p>
            <Button variant="dark" className="w-full" icon="handshake" loading={!!busy} disabled={!signer} onClick={() => void run("Checking and settling…", async () => settleSwap(signer!, await w(s.tokenA), s))}>{busy ?? "Settle swap"}</Button>
          </>
        )}
        {s.status === "settled" && s.settleTx && <StatusNote tone="ok">Settled in one transaction: <TxLink hash={s.settleTx} /></StatusNote>}
        {err && <StatusNote tone="err">{err}</StatusNote>}
      </div>
    </Modal>
  );
}
