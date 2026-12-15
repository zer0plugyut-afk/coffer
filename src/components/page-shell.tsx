import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "./brand";
import { ThemeToggle } from "./theme-toggle";

/** Frame for the scaffold pages: slim header (wallet slot on the right), title, content. */
export function PageShell({ title, intro, children, nav }: { title: string; intro: string; children: ReactNode; nav?: "app" | "docs" }) {
  const tabs = [
    { href: "/app", label: "Wallet", key: "app" },
    { href: "/docs", label: "Docs", key: "docs" },
  ];
  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <div aria-hidden className="hero-wash pointer-events-none absolute inset-x-0 top-0 h-[520px]" />
      <header className="relative z-10 mx-auto flex max-w-[1180px] items-center justify-between gap-3 px-5 py-5 sm:px-10">
        <Link href="/" aria-label="Coffer home" className="text-[24px]">
          <Wordmark size={28} />
        </Link>
        <nav className="hidden items-center gap-1 rounded-full bg-well p-1 text-[14px] font-medium sm:flex">
          {tabs.map((t) => (
            <Link key={t.key} href={t.href} className={`rounded-full px-4 py-1.5 ${nav === t.key ? "bg-surface shadow-sm ring-1 ring-ink/[0.06]" : "text-ink/60 hover:text-ink"}`}>
              {t.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/app" className="rounded-full bg-ink px-4 py-2.5 text-[14px] font-medium text-on-ink hover:opacity-85">
            Launch App
          </Link>
        </div>
      </header>
      <main className="relative z-10 mx-auto max-w-[1180px] px-5 pt-8 pb-24 sm:px-10">
        <h1 className=" text-[40px] leading-[1] font-medium tracking-[var(--tracking-display)] sm:text-[60px]">{title}</h1>
        <p className="mt-4 max-w-[60ch] text-[18px] leading-[1.45] text-ink/65">{intro}</p>
        <div className="mt-10">{children}</div>
      </main>
    </div>
  );
}

export function PreviewCard({ icon, title, body, tag }: { icon: ReactNode; title: string; body: string; tag?: string }) {
  return (
    <div className="rounded-3xl bg-surface p-6 ring-1 ring-inset ring-ink/[0.07]">
      <div className="flex items-center justify-between gap-3">
        <span className="grid h-11 w-11 place-items-center rounded-2xl bg-well text-ink ring-1 ring-inset ring-ink/[0.06]">{icon}</span>
        {tag && <span className="rounded-full bg-well px-2.5 py-1 text-[12px] font-medium text-ink/55">{tag}</span>}
      </div>
      <h3 className="mt-5 text-[20px] font-medium tracking-[var(--tracking-snug)]">{title}</h3>
      <p className="mt-2 text-[15px] leading-[1.5] text-ink/60">{body}</p>
    </div>
  );
}
