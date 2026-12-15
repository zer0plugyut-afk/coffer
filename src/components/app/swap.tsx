"use client";

import { useMemo, useState } from "react";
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
import { usePrices } from "./portfolio";
import { TokenLogo, TokenPicker } from "./token-ui";

const STATUS: Record<Swap["status"], { label: string; tone: "neutral" | "green" | "amber" | "red" | "blue" }> = {
  posted: { label: "Waiting for quote", tone: "blue" },
  quoted: { label: "Quote ready", tone: "amber" },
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
            { label: "A market maker quotes", state: "done", detail: "The maker reads your request and offers an amount, or declines." },
            { label: "You accept or cancel", state: "done", detail: "Coffer checks the maker's payment on your device. If it covers your minimum, you sign your side." },
            { label: "Both sides settle together", state: "done", detail: "The maker settles. Both payments land in one Stellar transaction, or neither does." },
          ]}
        />
        <p className="mt-4 text-[13px] leading-5 text-muted">Requests and quotes run out of time on their own. Don&apos;t move the token you&apos;re selling while a swap is waiting to settle.</p>
        <div className="mt-4"><Button size="sm" href="/docs/swap" iconRight="arrow-right">Read the Swap guide</Button></div>
      </Modal>
    </div>
  );
}

/* ───────────── New request (guided) ───────────── */

function NewRequest({ subject, makers, isMaker }: { subject: string; makers: string[]; isMaker: boolean }) {
  const { signer, wallets, unlockToken } = useSession();
  const qc = useQueryClient();
  const acct = useAccountInfo(subject);
  const views = usePrivateViews().data ?? {};
  const [step, setStep] = useState(0);
  const [a, setA] = useState(DEFAULT_TOKENS[1]?.contract ?? DEFAULT_TOKENS[0]!.contract);
  const [b, setB] = useState(DEFAULT_TOKENS[0]!.contract);
  const [amt, setAmt] = useState("");
  const [min, setMin] = useState("");
  const [exp, setExp] = useState("60");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const ta = tokenByContract(a), tb = tokenByContract(b);
  const rate = useRate(ta, tb);
  const amount = parseAmount(amt), minimum = parseAmount(min);
  const reg = (c: string) => acct.data?.confidential.find((x) => x.token === c)?.registered;
  const spendable = views[a]?.spendable;
  const fair = rate && amount ? toUnits((Number(amount) / 1e7) * rate) : null;

  if (isMaker) return <Card className="p-6"><p className="text-[14px] leading-6 text-muted">This account is a market maker. Use the Maker desk to quote requests. Post your own requests from another account.</p></Card>;

  const pick = (side: "a" | "b", v: string) => {
    if (side === "a") { if (v === b) setB(a); setA(v); } else { if (v === a) setA(b); setB(v); }
  };

  async function post() {
    if (!signer || !amount || !minimum) return;
    setErr(null);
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
      setStep(0); setAmt(""); setMin("");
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

  return (
    <Card className="p-6">
      <div className="mb-1 text-[18px] tracking-[-0.03em]">New swap request</div>
      <p className="mb-5 text-[13px] leading-5 text-muted">Ask a market maker for a price. Your amounts stay private.</p>
      <Stepper steps={["Tokens", "Amounts", "Review"]} at={step} onPick={setStep} />
      <div className="mt-5 space-y-4">
        {step === 0 && (
          <>
            <Field label="You sell"><TokenPicker value={a} onChange={(v) => pick("a", v)} label="Token to sell" /></Field>
            <div className="flex justify-center">
              <button type="button" aria-label="Swap direction" onClick={() => { setA(b); setB(a); }} className="grid h-9 w-9 cursor-pointer place-items-center rounded-full bg-well text-ink/60 hover:text-ink">
                <Icon name="flip" size={16} />
              </button>
            </div>
            <Field label="You get"><TokenPicker value={b} onChange={(v) => pick("b", v)} label="Token to get" /></Field>
            {rate && <p className="text-[13px] text-muted">Market price: 1 {ta.symbol} ≈ {fmtRate(rate)} {tb.symbol}</p>}
            <Button variant="dark" className="w-full" iconRight="arrow-right" onClick={() => setStep(1)}>Next</Button>
          </>
        )}
        {step === 1 && (
          <>
            <AmountWell label={`Amount of ${ta.symbol} to sell`} value={amt} onChange={setAmt} suffix={<TokenLogo symbol={ta.symbol} size={26} />}
              hint={spendable !== undefined ? `Spendable: ${fmtAmount(spendable)} ${ta.symbol}` : "Unlock your wallet on the Assets page to see your balance."}
              max={spendable ? () => setAmt((Number(spendable) / 1e7).toString()) : undefined} />
            <AmountWell label={`Least ${tb.symbol} you'll accept`} value={min} onChange={setMin} suffix={<TokenLogo symbol={tb.symbol} size={26} />}
              hint={fair !== null ? <>At market price you&apos;d get about <b className="font-normal text-ink">{fmtAmount(fair)} {tb.symbol}</b>. <button type="button" className="cursor-pointer underline" onClick={() => setMin((Number((fair * 99n) / 100n) / 1e7).toString())}>Use market −1%</button></> : "This is your asking price. Quotes below it can't be accepted."} />
            <div className="flex gap-2">
              <Button className="flex-1" icon="arrow-left" onClick={() => setStep(0)}>Back</Button>
              <Button variant="dark" className="flex-1" iconRight="arrow-right" disabled={!amount || !minimum} onClick={() => setStep(2)}>Next</Button>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <div className="rounded-2xl bg-well p-4 text-[14px]">
              <Row k="You sell" v={<Amt v={amount} c={a} />} />
              <Row k="You get at least" v={<Amt v={minimum} c={b} />} />
              {rate && amount && minimum && <Row k="Your price" v={<span className="tabular-nums">1 {ta.symbol} = {fmtRate(Number(minimum) / Number(amount))} {tb.symbol} <span className="text-muted">(market {fmtRate(rate)})</span></span>} />}
            </div>
            <Field label="Request stays open for">
              <KiteSelect value={exp} onChange={setExp} options={EXPIRY} label="Request expiry" className="w-full" />
            </Field>
            <p className="flex gap-2 text-[12px] leading-5 text-muted"><Icon name="lock" size={14} className="mt-0.5 shrink-0" /> The amounts are locked on your device so only you and the market maker can read them. Coffer stores only the locked copy.</p>
            {blockers.map((x) => <StatusNote key={x} tone="warn">{x}</StatusNote>)}
            {err && <StatusNote tone="err">{err}</StatusNote>}
            {done && !err && <StatusNote tone="ok">Request posted. You&apos;ll see the quote in My swaps.</StatusNote>}
            <div className="flex gap-2">
              <Button className="flex-1" icon="arrow-left" onClick={() => setStep(1)}>Back</Button>
              <Button variant="dark" className="flex-1" icon="send" loading={!!busy} disabled={!signer || !amount || !minimum || blockers.length > 0} onClick={() => void post()}>{busy ?? "Post request"}</Button>
            </div>
          </>
        )}
      </div>
    </Card>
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
