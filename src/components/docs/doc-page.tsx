import { ArrowLeft, ArrowRight, ArrowSquareOut, CheckCircle, Info, Lightbulb, Warning } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import type { ReactNode } from "react";
import { docHref, docNeighbors } from "@/lib/docs-nav";
import { accountUrl, txUrl } from "@/lib/config";

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function DocPage({ slug, children }: { slug: string; children: ReactNode }) {
  const { prev, next, page } = docNeighbors(slug);
  return (
    <article className="min-w-0">
      <header className="mb-8 border-b border-ink/[0.06] pb-6">
        <h1 className="text-[34px] leading-[1.05] font-medium tracking-[var(--tracking-display)] sm:text-[42px]">{page?.title}</h1>
        <p className="mt-3 max-w-[64ch] text-[17px] leading-[1.5] text-ink/65">{page?.description}</p>
      </header>
      <div className="docs-body space-y-5 text-[15.5px] leading-[1.7] text-ink/75">{children}</div>
      <nav aria-label="Previous and next page" className="mt-14 grid gap-3 border-t border-ink/[0.06] pt-6 sm:grid-cols-2">
        {prev ? (
          <Link href={docHref(prev.slug)} className="group flex min-w-0 items-center gap-3 rounded-2xl bg-surface px-5 py-4 ring-1 ring-inset ring-ink/[0.08] hover:ring-ink/20">
            <ArrowLeft size={18} className="shrink-0 text-ink/50 transition-transform group-hover:-translate-x-0.5" />
            <span className="min-w-0">
              <span className="block text-[12px] text-muted">Previous</span>
              <span className="block truncate text-[15px] font-medium">{prev.title}</span>
            </span>
          </Link>
        ) : <span />}
        {next && (
          <Link href={docHref(next.slug)} className="group flex min-w-0 items-center justify-end gap-3 rounded-2xl bg-surface px-5 py-4 text-right ring-1 ring-inset ring-ink/[0.08] hover:ring-ink/20 sm:col-start-2">
            <span className="min-w-0">
              <span className="block text-[12px] text-muted">Next</span>
              <span className="block truncate text-[15px] font-medium">{next.title}</span>
            </span>
            <ArrowRight size={18} className="shrink-0 text-ink/50 transition-transform group-hover:translate-x-0.5" />
          </Link>
        )}
      </nav>
    </article>
  );
}

export function H2({ children }: { children: string }) {
  return <h2 id={slugify(children)} className="scroll-mt-24 pt-5 text-[24px] leading-tight font-medium tracking-[var(--tracking-snug)] text-ink">{children}</h2>;
}
export function H3({ children }: { children: ReactNode }) {
  return <h3 className="pt-2 text-[18px] font-medium tracking-[-0.01em] text-ink">{children}</h3>;
}
export const B = ({ children }: { children: ReactNode }) => <strong className="font-medium text-ink">{children}</strong>;
export const A = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="text-ink underline decoration-ink/25 underline-offset-3 hover:decoration-ink">{children}</Link>;
export const Code = ({ children }: { children: ReactNode }) => <code className="rounded-md bg-well px-1.5 py-0.5 font-mono text-[13.5px] text-ink">{children}</code>;

export function UL({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5 marker:text-ink/35">{children}</ul>;
}

export function Steps({ items }: { items: { title: string; body: ReactNode }[] }) {
  return (
    <ol className="grid gap-3">
      {items.map((it, i) => (
        <li key={i} className="flex gap-4 rounded-2xl bg-surface p-4 ring-1 ring-inset ring-ink/[0.07] sm:p-5">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink text-[13px] text-on-ink">{i + 1}</span>
          <div className="min-w-0">
            <div className="text-[15.5px] font-medium text-ink">{it.title}</div>
            <div className="mt-1 text-[14.5px] leading-[1.6] text-ink/70">{it.body}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Cards({ items }: { items: { title: string; body: ReactNode; href?: string }[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {items.map((it) => {
        const inner = (
          <>
            <div className="text-[15.5px] font-medium text-ink">{it.title}</div>
            <div className="mt-1 text-[14px] leading-[1.6] text-ink/65">{it.body}</div>
          </>
        );
        return it.href ? (
          <Link key={it.title} href={it.href} className="rounded-2xl bg-surface p-5 ring-1 ring-inset ring-ink/[0.07] transition-shadow hover:ring-ink/20">{inner}</Link>
        ) : (
          <div key={it.title} className="rounded-2xl bg-surface p-5 ring-1 ring-inset ring-ink/[0.07]">{inner}</div>
        );
      })}
    </div>
  );
}

const TONES = {
  info: { icon: Info, cls: "bg-[#8cc6f6]/[0.14] text-ink" },
  tip: { icon: Lightbulb, cls: "bg-[#0c9a53]/[0.10] text-ink" },
  warn: { icon: Warning, cls: "bg-[#ffb020]/[0.14] text-ink" },
  ok: { icon: CheckCircle, cls: "bg-[#0c9a53]/[0.10] text-ink" },
};

export function Callout({ tone = "info", title, children }: { tone?: keyof typeof TONES; title?: string; children: ReactNode }) {
  const t = TONES[tone];
  const I = t.icon;
  return (
    <div className={`flex gap-3 rounded-2xl p-4 ${t.cls}`}>
      <I size={19} className="mt-0.5 shrink-0 opacity-80" />
      <div className="min-w-0 text-[14.5px] leading-[1.6]">
        {title && <div className="font-medium">{title}</div>}
        <div className="text-ink/75">{children}</div>
      </div>
    </div>
  );
}

export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-2xl bg-surface ring-1 ring-inset ring-ink/[0.07]">
      <table className="w-full min-w-[480px] border-collapse text-left text-[14px]">
        <thead>
          <tr className="bg-well/70 text-[12.5px] text-ink/55">
            {head.map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-ink/[0.06] align-top">
              {r.map((c, j) => <td key={j} className="px-4 py-2.5 text-ink/75">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Addr({ value, tx }: { value: string; tx?: boolean }) {
  return (
    <a href={tx ? txUrl(value) : accountUrl(value)} target="_blank" rel="noreferrer" className="inline-flex min-w-0 max-w-full items-center gap-1.5 font-mono text-[12.5px] text-ink hover:underline">
      <span className="break-all">{value}</span>
      <ArrowSquareOut size={13} className="shrink-0 opacity-60" />
    </a>
  );
}
