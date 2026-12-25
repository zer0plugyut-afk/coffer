import { ArrowRight, ArrowsLeftRight, Bank, BookOpen, Coins, Eye, Fingerprint, GitMerge, Key, LockKey, SealCheck, ShieldCheck, Stack, TrendUp, Users, Vault, Wallet } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import type { ReactNode } from "react";
import { Footer } from "@/components/footer";
import { HeroDemo } from "@/components/hero-demo";
import { BorrowSection, EarnSection } from "@/components/landing-defi";
import { InView, Rise, WordRotate } from "@/components/motion";
import { SiteNav } from "@/components/site-nav";

function SectionTitle({ eyebrow, title, intro }: { eyebrow: string; title: string; intro?: string }) {
  return (
    <div className="max-w-[760px]">
      <span className="text-[14px] font-medium tracking-[0.02em] text-tail-ink uppercase">{eyebrow}</span>
      <h2 className="mt-3 text-[38px] leading-[1] font-medium tracking-[var(--tracking-display)] sm:text-[56px]">{title}</h2>
      {intro && <p className="mt-4 text-[18px] leading-[1.45] text-ink/60 sm:text-[20px]">{intro}</p>}
    </div>
  );
}

const btnInk = "inline-flex items-center justify-center gap-2 rounded-full bg-ink px-6 py-3.5 text-[16px] font-medium text-on-ink transition-opacity hover:opacity-85";
const btnSoft = "inline-flex items-center justify-center gap-2 rounded-full bg-surface px-6 py-3.5 text-[16px] font-medium ring-1 ring-inset ring-ink/[0.1] transition-colors hover:bg-well";

export default function Home() {
  return (
    <main className="overflow-x-clip">
      <SiteNav />
      <Hero />
      <Facts />
      <Features />
      <Ledger />
      <EarnSection />
      <BorrowSection />
      <How />
      <Compliance />
      <Under />
      <Faq />
      <Cta />
      <Footer />
    </main>
  );
}

function StellarMark({ className = "h-[1.05em] w-[1.05em]" }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/tokens/xlm.svg" alt="" aria-hidden className={`inline-block shrink-0 rounded-full align-[-0.12em] ${className}`} />;
}

function Brand({ src, name }: { src: string; name: string }) {
  return (
    <span className="inline-flex items-baseline gap-[0.3em] whitespace-nowrap">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" aria-hidden className="inline-block h-[1.05em] w-[1.05em] shrink-0 self-center rounded-full object-cover ring-1 ring-ink/[0.08]" />
      <b className="font-semibold text-ink">{name}</b>
    </span>
  );
}

function Feature({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-baseline gap-[0.25em] whitespace-nowrap">
      <span aria-hidden className="inline-flex shrink-0 self-center text-tail-ink">{icon}</span>
      <b className="font-semibold text-ink">{children}</b>
    </span>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden pb-20">
      <div aria-hidden className="hero-wash absolute inset-0" />
      <div aria-hidden className="hero-grid absolute inset-0" />
      <div className="relative z-10 mx-auto grid w-full max-w-[1320px] items-center gap-14 px-5 pt-32 sm:px-10 lg:min-h-[100svh] lg:grid-cols-[1.1fr_1fr] lg:gap-10 lg:pt-28">
        <div>
          <Rise>
            <span className="glass inline-flex items-center gap-2 rounded-full py-1.5 pr-4 pl-1.5 text-[14px] font-medium">
              <span className="grid h-6 w-6 place-items-center rounded-full bg-ink text-on-ink">
                <LockKey size={13} weight="bold" />
              </span>
              Private tokens on <StellarMark /> Stellar
            </span>
          </Rise>
          <Rise delay={120}>
            <h1 className="mt-6 text-[48px] leading-[0.95] font-medium tracking-[var(--tracking-display)] sm:text-[72px] lg:text-[84px]">
              Keep your <WordRotate words={["balances", "payments", "savings", "payroll"]} /> private on Stellar.
            </h1>
          </Rise>
          <Rise delay={240}>
            <p className="mt-6 max-w-[48ch] text-[18px] leading-[1.45] text-ink/70 sm:text-[20px]">
              <b className="font-semibold text-ink">Coffer (Wallet)</b> is a confidential wallet on <Brand src="/tokens/xlm.svg" name="Stellar" />: a personal wallet, an M-of-N Safe with co-signers,{" "}
              <Feature icon={<ArrowsLeftRight size="0.95em" weight="bold" />}>private swaps</Feature> with an auto-quoting maker,{" "}
              <Feature icon={<TrendUp size="0.95em" weight="bold" />}>Earn</Feature> on <Brand src="/brand/blend.webp" name="Blend" /> and <Brand src="/brand/defindex.webp" name="DeFindex" />, and{" "}
              <Feature icon={<Bank size="0.95em" weight="bold" />}>lending &amp; borrowing</Feature> on <Brand src="/brand/blend.webp" name="Blend" /> and <Brand src="/brand/xoxno.svg" name="XOXNO" />. Amounts stay hidden from everyone but you, your co-signers and anyone you choose to show with the auditor view.
            </p>
          </Rise>
          <Rise delay={360}>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/app" className={btnInk}>
                Launch App <ArrowRight size={18} weight="bold" />
              </Link>
              <Link href="/app/new" className={btnSoft}>
                <Vault size={18} /> Create a Safe
              </Link>
              <Link href="/docs" className={btnSoft}>
                <BookOpen size={18} /> Read Docs
              </Link>
            </div>
          </Rise>
          <Rise delay={480}>
            <p className="mt-6 text-[14px] text-ink/50">Try the card on the right. Everything on it is clickable.</p>
          </Rise>
        </div>
        <Rise delay={300}>
          <HeroDemo />
        </Rise>
      </div>
    </section>
  );
}

function Facts() {
  const facts = [
    { n: "1–2 s", d: "to make a private-transfer proof, in your own browser" },
    { n: "2 of 3", d: "co-signers must approve before a Safe moves anything" },
    { n: "0", d: "amounts shown on the public Stellar ledger" },
    { n: "1 key", d: "lets a co-signer or auditor read a Safe's history" },
  ];
  return (
    <section className="mx-auto max-w-[1320px] px-5 sm:px-10">
      <InView>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl bg-ink/[0.07] ring-1 ring-ink/[0.07] lg:grid-cols-4">
          {facts.map((f) => (
            <div key={f.n} className="bg-surface p-6 sm:p-8">
              <dt className="text-[34px] leading-none font-medium tracking-[var(--tracking-tight)] tabular-nums sm:text-[44px]">{f.n}</dt>
              <dd className="mt-3 text-[14px] leading-[1.4] text-ink/60 sm:text-[15px]">{f.d}</dd>
            </div>
          ))}
        </dl>
      </InView>
    </section>
  );
}

function FeatureCard({ icon, title, body, points }: { icon: ReactNode; title: string; body: string; points: string[] }) {
  return (
    <article className="flex flex-col rounded-3xl bg-surface p-7 ring-1 ring-inset ring-ink/[0.07] sm:p-8">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-ink text-on-ink">{icon}</span>
      <h3 className="mt-6 text-[26px] leading-[1.05] font-medium tracking-[var(--tracking-tight)]">{title}</h3>
      <p className="mt-3 text-[16px] leading-[1.5] text-ink/65">{body}</p>
      <ul className="mt-5 flex flex-wrap gap-2">
        {points.map((p) => (
          <li key={p} className="rounded-full bg-well px-3 py-1 text-[13px] text-ink/70 ring-1 ring-inset ring-ink/[0.05]">
            {p}
          </li>
        ))}
      </ul>
    </article>
  );
}

function Features() {
  return (
    <section id="features" className="mx-auto max-w-[1320px] scroll-mt-24 px-5 py-28 sm:px-10">
      <InView>
        <SectionTitle eyebrow="What you get" title="Four things that make Coffer different." />
        <div className="mt-12 grid gap-4 md:grid-cols-2">
          <FeatureCard
            icon={<LockKey size={24} />}
            title="Private balances and transfers"
            body="Your token amounts are sealed on Stellar. People can see that a payment happened, but not how much. The proof is made on your device in a second or two."
            points={["Pedersen commitments", "Noir proofs in your browser", "stellar-confidential v0.8.0"]}
          />
          <FeatureCard
            icon={<Users size={24} />}
            title="A 2-of-3 Safe for your team"
            body="Add co-signers, set how many must agree, and keep a clear queue of what is waiting. Every co-signer can see the real amount before they sign."
            points={["OpenZeppelin Smart Accounts", "Pending signatures", "Shared Safe visibility"]}
          />
          <FeatureCard
            icon={<ShieldCheck size={24} />}
            title="Compliance without exposure"
            body="Name an auditor who can read your history, or prove a single payment to a bank, a teammate or a tax desk. Nobody gets more than you chose to show."
            points={["Auditor Console", "Selective disclosure proofs", "Per-transfer sharing"]}
          />
          <FeatureCard
            icon={<Wallet size={24} />}
            title="Personal wallet and team Safe, one app"
            body="Switch between your own wallet and any Safe you co-sign. Shield tokens, merge incoming transfers, send privately, and unshield when you need public tokens."
            points={["Shield", "Merge pending", "Private send", "Unshield", "Many tokens"]}
          />
        </div>
      </InView>
    </section>
  );
}

/** What the public ledger shows versus what you see. */
function Ledger() {
  const rows = [
    { l: "From", pub: "GA7K…M2QP", you: "Ama (you)" },
    { l: "To", pub: "GBK4…7QX2", you: "Supplier Co." },
    { l: "Token", pub: "cUSDC", you: "cUSDC" },
    { l: "Amount", pub: "sealed commitment", you: "2,500.00", sealed: true },
  ];
  return (
    <section className="mx-auto max-w-[1320px] px-5 pb-28 sm:px-10">
      <InView>
        <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <SectionTitle eyebrow="On Stellar" title="Same payment, two views." intro="Anyone can look at a Stellar transaction. With Coffer, the amount is the part they cannot read. Addresses stay public, so the network can still do its job." />
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              { h: "What the public ledger shows", k: "pub" as const },
              { h: "What you and your co-signers see", k: "you" as const },
            ].map((c) => (
              <div key={c.k} className={`rounded-3xl p-6 ring-1 ring-inset ${c.k === "you" ? "bg-ink text-on-ink ring-ink" : "bg-surface ring-ink/[0.07]"}`}>
                <h3 className={`text-[15px] font-medium ${c.k === "you" ? "text-on-ink/70" : "text-ink/55"}`}>{c.h}</h3>
                <dl className="mt-5 space-y-4">
                  {rows.map((r) => (
                    <div key={r.l} className="flex items-baseline justify-between gap-3">
                      <dt className={`text-[14px] ${c.k === "you" ? "text-on-ink/55" : "text-ink/45"}`}>{r.l}</dt>
                      <dd className={`min-w-0 truncate text-right tabular-nums ${r.l === "Amount" ? "text-[18px] font-medium" : "text-[15px]"} ${c.k === "pub" && r.sealed ? "font-mono text-[13px] text-ink/45" : ""}`}>{r[c.k]}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </div>
      </InView>
    </section>
  );
}

function How() {
  const steps = [
    { icon: <Coins size={22} />, t: "Shield", d: "Move public tokens into a private balance." },
    { icon: <GitMerge size={22} />, t: "Merge", d: "Incoming transfers wait in pending until you merge them." },
    { icon: <Fingerprint size={22} />, t: "Approve", d: "Co-signers check the amount, then sign. Two of three go through." },
    { icon: <Eye size={22} />, t: "Send or unshield", d: "Send privately, or take tokens back to a public balance." },
  ];
  return (
    <section id="how" className="mx-auto max-w-[1320px] scroll-mt-24 px-5 pb-28 sm:px-10">
      <InView>
        <SectionTitle eyebrow="How it works" title="From public tokens to private payments." />
        <ol className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.t} className="relative rounded-3xl bg-well p-6 ring-1 ring-inset ring-ink/[0.06]">
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-surface ring-1 ring-inset ring-ink/[0.08]">{s.icon}</span>
                <span className="font-mono text-[13px] text-ink/40">0{i + 1}</span>
              </div>
              <h3 className="mt-5 text-[22px] font-medium tracking-[var(--tracking-snug)]">{s.t}</h3>
              <p className="mt-2 text-[15px] leading-[1.5] text-ink/60">{s.d}</p>
            </li>
          ))}
        </ol>
      </InView>
    </section>
  );
}

function Compliance() {
  return (
    <section id="compliance" className="mx-auto max-w-[1320px] scroll-mt-24 px-5 pb-28 sm:px-10">
      <InView>
        <div className="rounded-[32px] bg-surface p-7 ring-1 ring-inset ring-ink/[0.07] sm:p-12">
          <SectionTitle eyebrow="Compliance" title="Private, and still accountable." intro="Two separate tools, so you pick how much anyone sees." />
          <div className="mt-10 grid gap-4 md:grid-cols-2">
            <div className="rounded-3xl bg-well p-6 ring-1 ring-inset ring-ink/[0.06] sm:p-8">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-ink text-on-ink">
                <Key size={24} />
              </span>
              <h3 className="mt-5 text-[24px] font-medium tracking-[var(--tracking-tight)]">Auditor Console</h3>
              <p className="mt-2 text-[16px] leading-[1.5] text-ink/65">Pick an auditor when you register. They get one key that reads every transfer and balance under their id, without any help from you. A Safe has its own, so every co-signer can follow along.</p>
              <p className="mt-4 text-[13px] text-ink/45">Standing access, set up once.</p>
            </div>
            <div className="rounded-3xl bg-well p-6 ring-1 ring-inset ring-ink/[0.06] sm:p-8">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-ink text-on-ink">
                <SealCheck size={24} />
              </span>
              <h3 className="mt-5 text-[24px] font-medium tracking-[var(--tracking-tight)]">Selective disclosure</h3>
              <p className="mt-2 text-[16px] leading-[1.5] text-ink/65">Pick one payment and make a proof for one person: a bank, a teammate, a tax desk. They can check it against Stellar, and it shows that payment only.</p>
              <p className="mt-4 text-[13px] text-ink/45">One payment, one person, no replays.</p>
            </div>
          </div>
        </div>
      </InView>
    </section>
  );
}

function Under() {
  const items = [
    { icon: <Stack size={22} />, t: "Pedersen commitments", d: "On the Grumpkin curve. A balance is a commitment, so the number itself is never written on chain." },
    { icon: <Fingerprint size={22} />, t: "Noir UltraHonk proofs", d: "Made in your browser with bb.js and checked by the contract. About 1 to 2 seconds each." },
    { icon: <Users size={22} />, t: "OpenZeppelin Smart Accounts", d: "M-of-N approvals decide who can move a Safe's funds." },
    { icon: <Key size={22} />, t: "Auditor ids", d: "Each account binds to an auditor key. Every transfer carries a copy sealed to it." },
    { icon: <SealCheck size={22} />, t: "Disclosure proofs", d: "Off-chain proofs tied to one transfer event, sealed to the person you share with." },
    { icon: <Coins size={22} />, t: "Many tokens", d: "Confidential tokens come from one factory, so a new token works with the same wallet." },
  ];
  return (
    <section className="mx-auto max-w-[1320px] px-5 pb-28 sm:px-10">
      <InView>
        <SectionTitle eyebrow="Under the hood" title="The pieces, for the curious." intro="Built on OpenZeppelin's stellar-confidential library (v0.8.0) and Stellar smart accounts." />
        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((i) => (
            <div key={i.t} className="rounded-3xl bg-surface p-6 ring-1 ring-inset ring-ink/[0.07]">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-well ring-1 ring-inset ring-ink/[0.06]">{i.icon}</span>
              <h3 className="mt-4 font-mono text-[15px] font-medium">{i.t}</h3>
              <p className="mt-2 text-[15px] leading-[1.5] text-ink/60">{i.d}</p>
            </div>
          ))}
        </div>
      </InView>
    </section>
  );
}

function Faq() {
  const qs = [
    { q: "What stays hidden?", a: "Token amounts and balances. Sender and recipient addresses are still visible on Stellar." },
    { q: "Who can see my Safe's balances?", a: "The co-signers, plus the auditor you picked when the Safe was created. Nobody else." },
    { q: "Do I need to install anything?", a: "No. Proofs are made in your browser. You sign with a Stellar wallet such as Varial Wallet." },
    { q: "Can I get my tokens back to normal?", a: "Yes. Unshield moves them from your private balance back to a public one." },
  ];
  return (
    <section className="mx-auto max-w-[900px] px-5 pb-28 sm:px-10">
      <InView>
        <SectionTitle eyebrow="Questions" title="Quick answers." />
        <div className="mt-10 divide-y divide-ink/[0.08] rounded-3xl bg-surface ring-1 ring-inset ring-ink/[0.07]">
          {qs.map((x) => (
            <details key={x.q} className="group px-6 py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[18px] font-medium [&::-webkit-details-marker]:hidden">
                {x.q}
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-well text-[18px] transition-transform group-open:rotate-45">+</span>
              </summary>
              <p className="mt-3 text-[16px] leading-[1.5] text-ink/65">{x.a}</p>
            </details>
          ))}
        </div>
      </InView>
    </section>
  );
}

function Cta() {
  return (
    <section className="mx-auto max-w-[1320px] px-5 pb-24 sm:px-10">
      <InView>
        <div className="relative overflow-hidden rounded-[32px] bg-ink px-6 py-16 text-center text-on-ink sm:px-12 sm:py-24">
          <div aria-hidden className="absolute -top-24 left-1/2 h-48 w-[60%] -translate-x-1/2 rounded-full bg-tail/25 blur-3xl" />
          <h2 className="relative mx-auto max-w-[16ch] text-[40px] leading-[0.98] font-medium tracking-[var(--tracking-display)] sm:text-[64px]">Lock it up. Share only what you choose.</h2>
          <p className="relative mx-auto mt-5 max-w-[46ch] text-[18px] leading-[1.45] text-on-ink/70">Open your private wallet, or set up a Safe with your team in a few guided steps.</p>
          <div className="relative mt-9 flex flex-wrap justify-center gap-3">
            <Link href="/app" className="inline-flex items-center gap-2 rounded-full bg-on-ink px-6 py-3.5 text-[16px] font-medium text-ink hover:opacity-90">
              Launch App <ArrowRight size={18} weight="bold" />
            </Link>
            <Link href="/app/new" className="inline-flex items-center gap-2 rounded-full bg-tail px-6 py-3.5 text-[16px] font-medium text-black hover:opacity-90">
              <Vault size={18} /> Create a Safe
            </Link>
            <Link href="/docs" className="inline-flex items-center gap-2 rounded-full px-6 py-3.5 text-[16px] font-medium text-on-ink ring-1 ring-inset ring-on-ink/30 hover:bg-on-ink/10">
              <BookOpen size={18} /> Read Docs
            </Link>
          </div>
        </div>
      </InView>
    </section>
  );
}
