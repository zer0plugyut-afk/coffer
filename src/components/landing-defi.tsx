import { ArrowRight, LockKey } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import type { ReactNode } from "react";
import { Reveal } from "./motion";

/* Landing sections for Earn and Lending & Borrowing, with small instrument-style visuals. */

function SectionHead({ eyebrow, title, intro }: { eyebrow: string; title: string; intro: string }) {
  return (
    <div className="max-w-[760px]">
      <span className="text-[14px] font-medium tracking-[0.02em] text-tail-ink uppercase">{eyebrow}</span>
      <h2 className="mt-3 text-[38px] leading-[1] font-medium tracking-[var(--tracking-display)] sm:text-[56px]">{title}</h2>
      <p className="mt-4 text-[18px] leading-[1.45] text-ink/60 sm:text-[20px]">{intro}</p>
    </div>
  );
}

function VenueTag({ src, name, sub }: { src: string; name: string; sub: string }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" aria-hidden className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-ink/[0.08]" />
      <span className="flex flex-col leading-tight">
        <b className="text-[15px] font-semibold text-ink">{name}</b>
        <span className="text-[12.5px] text-ink/55">{sub}</span>
      </span>
    </span>
  );
}

function CardLabel({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="font-mono text-[11.5px] tracking-[0.08em] text-ink/50 uppercase">{children}</span>
      {right}
    </div>
  );
}

const SEGMENTS = 40;
function SegBar({ value, tone = "sky", label }: { value: number; tone?: "sky" | "amber" | "ink"; label: string }) {
  const lit = Math.round(value * SEGMENTS);
  const on = tone === "amber" ? "bg-tail" : tone === "ink" ? "bg-ink/70" : "bg-sky-2";
  return (
    <div className="flex h-7 items-stretch gap-[3px]" role="meter" aria-label={label} aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      {Array.from({ length: SEGMENTS }, (_, i) => (
        <i key={i} className={`flex-1 rounded-[2px] ${i < lit ? on : "bg-ink/[0.07]"}`} />
      ))}
    </div>
  );
}

function Step({ n, title, body, last }: { n: number; title: string; body: string; last?: boolean }) {
  return (
    <li className="relative flex gap-4 pb-6 last:pb-0">
      {!last && <span aria-hidden className="absolute top-8 left-[15px] h-[calc(100%-32px)] w-px bg-ink/[0.1]" />}
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink font-mono text-[13px] text-on-ink">{n}</span>
      <span>
        <b className="block text-[16px] font-medium text-ink">{title}</b>
        <span className="mt-1 block text-[15px] leading-[1.5] text-ink/60">{body}</span>
      </span>
    </li>
  );
}

/* ------------------------------------------------------------------ Earn */

function BatchVisual() {
  const deposits = [
    { who: "You", w: "62%" },
    { who: "Another wallet", w: "38%" },
    { who: "Another wallet", w: "50%" },
  ];
  return (
    <div className="rounded-[28px] bg-surface p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_24px_60px_-32px_rgba(20,40,80,0.25)] ring-1 ring-inset ring-ink/[0.07] sm:p-7">
      <CardLabel right={<span className="inline-flex items-center gap-1.5 rounded-full bg-well px-2.5 py-1 text-[12px] text-ink/60"><LockKey size={12} weight="bold" /> Amounts sealed</span>}>
        Private deposits, one batch
      </CardLabel>

      <ul className="mt-5 grid gap-2.5">
        {deposits.map((d, i) => (
          <li key={i} className="flex items-center gap-3 rounded-2xl bg-well px-3.5 py-2.5 ring-1 ring-inset ring-ink/[0.04]">
            <span className="w-[112px] shrink-0 text-[13.5px] text-ink/70">{d.who}</span>
            <span className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-ink/[0.06]">
              <span className="absolute inset-y-0 left-0 rounded-full bg-sky-2/80" style={{ width: d.w }} />
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-surface px-2 py-0.5 font-mono text-[12px] text-ink/60 ring-1 ring-inset ring-ink/[0.06]">
              <LockKey size={11} weight="bold" /> ••••
            </span>
          </li>
        ))}
      </ul>

      <div aria-hidden className="flex flex-col items-center py-2">
        <span className="h-4 w-px bg-ink/[0.14]" />
        <span className="-mt-[5px] h-2 w-2 rotate-45 border-r border-b border-ink/30" />
      </div>

      <div className="rounded-2xl bg-ink px-4 py-3.5 text-on-ink">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[14px] font-medium">Batch total</span>
          <span className="font-mono text-[12px] text-on-ink/60">the only amount the venue sees</span>
        </div>
        <div className="mt-2.5 flex h-2.5 overflow-hidden rounded-full bg-on-ink/15">
          <span className="h-full bg-sky-2" style={{ width: "41%" }} />
          <span className="h-full bg-sky-1" style={{ width: "25%" }} />
          <span className="h-full bg-tail" style={{ width: "34%" }} />
        </div>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl bg-well p-4 ring-1 ring-inset ring-ink/[0.04]">
          <VenueTag src="/brand/blend.webp" name="Blend" sub="Testnet v2.1 Pool" />
          <p className="mt-3 text-[13px] leading-[1.45] text-ink/60">Batch supplied to the pool. You receive private cBLEND shares.</p>
        </div>
        <div className="rounded-2xl bg-well p-4 ring-1 ring-inset ring-ink/[0.04]">
          <VenueTag src="/brand/defindex.webp" name="DeFindex" sub="XLM Yield Vault" />
          <p className="mt-3 text-[13px] leading-[1.45] text-ink/60">Batch deposited in the vault. You receive private cDFX shares.</p>
        </div>
      </div>
      <p className="mt-4 text-center text-[12.5px] text-ink/45">Illustration of how deposits are pooled. Bar sizes are not real amounts.</p>
    </div>
  );
}

export function EarnSection() {
  return (
    <section id="earn" className="mx-auto max-w-[1320px] scroll-mt-24 px-5 pb-28 sm:px-10">
      <Reveal>
        <div className="grid gap-12 lg:grid-cols-[0.95fr_1.05fr] lg:items-center">
          <div>
            <SectionHead
              eyebrow="Earn"
              title="Put private cXLM to work."
              intro="Deposit private cXLM into Blend or DeFindex on Stellar Testnet. Coffer pools deposits into batches per venue, so each person's amount stays private and only the batch total reaches the pool or vault."
            />
            <ol className="mt-9">
              <Step n={1} title="Shield XLM" body="Claim test XLM, shield it into private cXLM and merge it to spendable." />
              <Step n={2} title="Pick a venue and deposit" body="Choose Blend or DeFindex and send private cXLM to the Earn batcher. The minimum is 1 cXLM." />
              <Step n={3} title="Batched into the venue" body="The batcher unwraps only the batch total and supplies it to Blend or deposits it into DeFindex." />
              <Step n={4} title="Shares arrive privately" body="You receive your cBLEND or cDFX shares in your private balance. Withdrawals run the same path in reverse." last />
            </ol>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/app/wallet/earn" className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-[15px] font-medium text-on-ink hover:opacity-85">
                Open Earn <ArrowRight size={17} weight="bold" />
              </Link>
              <Link href="/docs/earn" className="inline-flex items-center gap-2 rounded-full bg-surface px-5 py-3 text-[15px] font-medium ring-1 ring-inset ring-ink/[0.1] hover:bg-well">
                How Earn works
              </Link>
            </div>
          </div>
          <BatchVisual />
        </div>
      </Reveal>
    </section>
  );
}

/* ------------------------------------------------ Lending & Borrowing */

function LoanVisual() {
  // Example preview: 1,000 cUSDC of collateral, borrow kept at a 50% target. LTV shown against a 0–100% scale.
  const ltv = 0.5;
  const liq = 0.96;
  return (
    <div className="rounded-[28px] bg-surface p-5 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_24px_60px_-32px_rgba(20,40,80,0.25)] ring-1 ring-inset ring-ink/[0.07] sm:p-7">
      <CardLabel right={<span className="inline-flex items-center gap-1.5 rounded-full bg-pill-green-bg px-2.5 py-1 text-[12px] font-medium text-pill-green">Healthy</span>}>
        Loan safety preview
      </CardLabel>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <div className="rounded-2xl bg-well p-4 ring-1 ring-inset ring-ink/[0.04]">
          <span className="text-[12.5px] text-ink/55">Collateral</span>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-[26px] leading-none font-medium tracking-[var(--tracking-tight)] tabular-nums">1,000</span>
            <span className="text-[13px] text-ink/60">cUSDC</span>
          </div>
        </div>
        <div className="rounded-2xl bg-well p-4 ring-1 ring-inset ring-ink/[0.04]">
          <span className="text-[12.5px] text-ink/55">Borrowed</span>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="inline-flex items-center gap-1 text-[26px] leading-none font-medium tracking-[var(--tracking-tight)]">
              <LockKey size={18} weight="bold" className="text-ink/50" /> ••••
            </span>
            <span className="text-[13px] text-ink/60">cXLM</span>
          </div>
        </div>
      </div>

      <div className="mt-6">
        <div className="mb-2 flex items-baseline justify-between">
          <span className="text-[13.5px] text-ink/65">Loan to value</span>
          <span className="font-mono text-[13px] tabular-nums text-ink">50%</span>
        </div>
        <div className="relative">
          <SegBar value={ltv} label="Loan to value, example at 50%" />
          <span aria-hidden className="absolute -top-1.5 -bottom-1.5 w-[2px] rounded-full bg-tail" style={{ left: `${liq * 100}%` }} />
        </div>
        <div className="relative mt-2 h-5 font-mono text-[11px] text-ink/45">
          <span className="absolute left-0">0%</span>
          <span className="absolute -translate-x-1/2" style={{ left: "25%" }}>25</span>
          <span className="absolute -translate-x-1/2 text-ink/70" style={{ left: "50%" }}>50</span>
          <span className="absolute -translate-x-1/2" style={{ left: "70%" }}>70</span>
          <span className="absolute right-0 text-tail-ink">96% liquidation</span>
        </div>
      </div>

      <div className="mt-5">
        <div className="mb-2 flex items-baseline justify-between">
          <span className="text-[13.5px] text-ink/65">Health factor</span>
          <span className="font-mono text-[13px] tabular-nums text-ink">1.92</span>
        </div>
        <div className="relative h-2.5 rounded-full bg-gradient-to-r from-pill-red/70 via-tail to-pill-green/80">
          <span aria-hidden className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-surface shadow-[0_1px_4px_rgba(0,0,0,0.25)] ring-2 ring-ink" style={{ left: "46%" }} />
        </div>
        <div className="mt-2 flex justify-between font-mono text-[11px] text-ink/45">
          <span>1.0 liquidation</span>
          <span>1.5 healthy</span>
          <span>3.0+</span>
        </div>
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {[
          { src: "/brand/blend.webp", name: "Blend", sub: "Testnet v2.1", ltv: 0.96, txt: "96%" },
          { src: "/brand/xoxno.svg", name: "XOXNO", sub: "Spoke 2", ltv: 0.89, txt: "89%" },
        ].map((v) => (
          <div key={v.name} className="rounded-2xl bg-well p-4 ring-1 ring-inset ring-ink/[0.04]">
            <div className="flex items-center justify-between gap-2">
              <VenueTag src={v.src} name={v.name} sub={v.sub} />
            </div>
            <div className="mt-3 flex items-baseline justify-between text-[12.5px] text-ink/60">
              <span>Max LTV (USDC)</span>
              <span className="font-mono tabular-nums text-ink">{v.txt}</span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink/[0.07]">
              <span className="block h-full rounded-full bg-sky-2" style={{ width: `${v.ltv * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
      <p className="mt-4 text-center text-[12.5px] text-ink/45">Example preview. Max LTV values are the venues' Stellar Testnet limits for USDC.</p>
    </div>
  );
}

export function BorrowSection() {
  return (
    <section id="borrow" className="mx-auto max-w-[1320px] scroll-mt-24 px-5 pb-28 sm:px-10">
      <Reveal>
        <div className="grid gap-12 lg:grid-cols-[1.05fr_0.95fr] lg:items-center">
          <div className="lg:order-2">
            <SectionHead
              eyebrow="Lending & borrowing"
              title="Borrow against private collateral."
              intro="Post private cUSDC or cXLM as collateral and borrow the other asset on Blend or XOXNO Lending. The borrowed tokens arrive shielded, and the public ledger never links your wallet to your collateral, debt, LTV or liquidation price."
            />
            <ol className="mt-9">
              <Step n={1} title="Shield your collateral" body="Shield test XLM, Blend Testnet USDC (Blend v2.1) or Circle Testnet USDC (XOXNO Lending) into private cXLM or cUSDC." />
              <Step n={2} title="Pick a venue and a target" body="Choose Blend Testnet v2.1 or XOXNO Lending, then a borrow target: 25% safe, 50% balanced, 70% higher." />
              <Step n={3} title="Review safety before you sign" body="See your live LTV, health factor, borrow APR and exact liquidation price." />
              <Step n={4} title="Loan delivered privately" body="The Borrow batcher supplies your collateral, borrows on the venue and sends the loan to your private balance. Top up or repay any time." last />
            </ol>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/app/wallet/borrow" className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-3 text-[15px] font-medium text-on-ink hover:opacity-85">
                Open Borrow <ArrowRight size={17} weight="bold" />
              </Link>
              <Link href="/docs/borrow" className="inline-flex items-center gap-2 rounded-full bg-surface px-5 py-3 text-[15px] font-medium ring-1 ring-inset ring-ink/[0.1] hover:bg-well">
                How Borrow works
              </Link>
            </div>
          </div>
          <div className="lg:order-1">
            <LoanVisual />
          </div>
        </div>
      </Reveal>
    </section>
  );
}
