"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { fmtAmount, tokenByContract } from "@/lib/config";
import { Wordmark } from "../brand";
import { Icon } from "../kite/icons";
import { Button, Card } from "../kite/ui";
import { ThemeToggle } from "../theme-toggle";
import { Addr, CopyButton, TxLink } from "./bits";
import { TokenLogo } from "./token-ui";
import type { EventCopy, ProofFile } from "@/lib/client/disclosure";

type Stored = {
  id: string; createdAt: string; txHash: string;
  token: { contract: string; symbol: string; underlyingSymbol: string };
  role: "sender" | "recipient"; amountDisplay: string | null; sender: string; recipient: string;
  closedAt: string | null; ledger: number | null; event: EventCopy | null; proof: ProofFile;
};
type State =
  | { s: "loading"; step: string }
  | { s: "missing" }
  | { s: "verified"; amount: bigint; sender: string; recipient: string }
  | { s: "invalid"; message: string };

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-ink/[0.06] px-4 py-2.5 first:border-t-0 sm:px-5">
      <span className="text-[13px] text-muted">{label}</span>
      <span className="flex min-w-0 max-w-full items-center text-[14px]">{children}</span>
    </div>
  );
}

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Public receipt: loads one shared proof and checks it against Stellar Testnet on its own, with no wallet. */
export function ProofReceipt({ id }: { id: string }) {
  const [rec, setRec] = useState<Stored | null>(null);
  const [state, setState] = useState<State>({ s: "loading", step: "Loading the proof…" });
  const started = useRef(false);

  const run = useCallback(async () => {
    setState({ s: "loading", step: "Loading the proof…" });
    let stored: Stored;
    try {
      const r = await fetch(`/api/proofs/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (r.status === 404) return setState({ s: "missing" });
      if (!r.ok) throw new Error("Coffer couldn't load this proof.");
      stored = (await r.json()) as Stored;
    } catch (e) {
      return setState({ s: "invalid", message: e instanceof Error ? e.message : "Coffer couldn't load this proof." });
    }
    setRec(stored);
    setState({ s: "loading", step: "Checking the proof on Stellar Testnet…" });
    try {
      const { checkProof } = await import("@/lib/client/disclosure");
      const res = await checkProof(stored.proof, { eventCopy: stored.event });
      if (!res.ok) return setState({ s: "invalid", message: res.message });
      const ev = res.result.event;
      if (ev.txHash.toLowerCase() !== stored.txHash.toLowerCase()) return setState({ s: "invalid", message: "The proof points to a different transaction than this receipt shows." });
      setState({ s: "verified", amount: res.result.amount, sender: ev.from, recipient: ev.to });
    } catch (e) {
      setState({ s: "invalid", message: e instanceof Error ? e.message : "The proof couldn't be checked." });
    }
  }, [id]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
  }, [run]);

  const tk = rec ? tokenByContract(rec.token.contract) : null;
  const verified = state.s === "verified";
  const when = rec?.closedAt ?? rec?.createdAt ?? null;

  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <div aria-hidden className="hero-wash pointer-events-none absolute inset-x-0 top-0 h-[360px] opacity-70" />
      <header className="relative z-10 border-b border-ink/[0.06] bg-paper/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[860px] items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <Link href="/" aria-label="Coffer home" className="text-[24px]"><Wordmark size={28} /></Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href="/app" className="rounded-full bg-ink px-4 py-2 text-[14px] font-medium text-on-ink hover:opacity-85">Open Coffer</Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-[620px] px-5 pt-10 pb-20 sm:px-8 sm:pt-14">
        <p className="mb-3 text-center text-[13px] text-muted">Payment proof on Stellar Testnet</p>

        {state.s === "missing" ? (
          <Card className="p-6 text-center sm:p-8">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-ink/[0.06] text-ink/60"><Icon name="warn" size={22} /></span>
            <h1 className="mt-4 text-[24px] tracking-[-0.04em]">This proof link doesn&apos;t exist</h1>
            <p className="mt-2 text-[14px] leading-5 text-muted">Check that you copied the whole link. Ask the sender to share it again.</p>
          </Card>
        ) : (
          <Card className="overflow-hidden bg-surface/80 backdrop-blur-xl">
            <div className="px-5 pt-7 pb-6 text-center sm:px-8">
              <div className="mx-auto mb-4 grid h-14 w-14 place-items-center rounded-full" aria-hidden>
                {state.s === "loading" ? (
                  <span className="h-12 w-12 animate-spin rounded-full border-[3px] border-ink/10 border-t-ink/60" />
                ) : verified ? (
                  <span className="grid h-14 w-14 place-items-center rounded-full bg-[#05a800] text-white"><Icon name="check" size={28} stroke={2.4} /></span>
                ) : (
                  <span className="grid h-14 w-14 place-items-center rounded-full bg-rose-500 text-white"><Icon name="warn" size={26} /></span>
                )}
              </div>
              <h1 role="status" aria-live="polite" className={`text-[24px] tracking-[-0.04em] sm:text-[28px] ${verified ? "text-[#05a800] dark:text-[#3df29a]" : state.s === "invalid" ? "text-rose-600 dark:text-rose-400" : ""}`}>
                {state.s === "loading" ? "Verifying proof…" : verified ? "Verified on Stellar Testnet" : "Invalid or tampered"}
              </h1>
              <p className="mx-auto mt-1.5 max-w-[44ch] text-[14px] leading-5 text-muted">
                {state.s === "loading"
                  ? state.step
                  : verified
                    ? "This proof was checked right now, in your browser, against the real transaction on Stellar."
                    : state.s === "invalid"
                      ? state.message
                      : ""}
              </p>

              {verified && tk && (
                <div className="mt-6 flex flex-col items-center gap-2">
                  <TokenLogo symbol={tk.symbol} size={44} />
                  <div className="flex max-w-full items-baseline justify-center gap-2">
                    <span className="min-w-0 truncate text-[40px] leading-none tracking-[-0.05em] tabular-nums sm:text-[48px]">{fmtAmount(state.amount)}</span>
                    <span className="text-[18px] text-ink/55">{tk.symbol}</span>
                  </div>
                  <span className="text-[13px] text-muted">Amount of one private payment</span>
                </div>
              )}
              {state.s === "invalid" && (
                <div className="mt-5"><Button size="sm" icon="refresh" onClick={() => void run()}>Check again</Button></div>
              )}
            </div>

            {rec && (
              <div className="border-t border-ink/[0.06]">
                <Row label="Proof from">
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name={rec.role === "sender" ? "up" : "down"} size={14} className="text-ink/55" />
                    {rec.role === "sender" ? "The sender" : "The recipient"}
                  </span>
                </Row>
                <Row label="Sender"><Addr value={verified ? state.sender : rec.sender} n={6} /></Row>
                <Row label="Recipient"><Addr value={verified ? state.recipient : rec.recipient} n={6} /></Row>
                <Row label="Token">
                  <span className="inline-flex items-center gap-2"><TokenLogo symbol={rec.token.symbol} size={20} />{rec.token.symbol}</span>
                </Row>
                <Row label="Transaction"><span className="flex min-w-0 items-center gap-1"><TxLink hash={rec.txHash} /><CopyButton value={rec.txHash} label="Copy transaction hash" /></span></Row>
                <Row label="Time">
                  {when ? <time dateTime={when} title={new Date(when).toLocaleString()} className="whitespace-nowrap tabular-nums">{new Date(when).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</time> : <span className="text-ink/40">–</span>}
                </Row>
              </div>
            )}
          </Card>
        )}

        {rec && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-1">
            <p className="max-w-[40ch] text-[12px] leading-4 text-muted">
              A private payment hides its amount on Stellar. The sender or recipient made this proof to show the amount of this one payment, and nothing else.
            </p>
            <button
              type="button"
              onClick={() => download(`coffer-proof-${rec.txHash.slice(0, 8)}.json`, JSON.stringify(rec.proof, null, 2))}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-muted ring-1 ring-inset ring-ink/[0.09] hover:text-ink"
            >
              <Icon name="receive" size={14} /> Download JSON
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
