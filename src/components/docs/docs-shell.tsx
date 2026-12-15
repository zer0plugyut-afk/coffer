"use client";

import { CaretDown, List, X } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { DOC_GROUPS, DOC_PAGES, docHref } from "@/lib/docs-nav";
import { Wordmark } from "../brand";
import { ThemeToggle } from "../theme-toggle";

function currentSlug(pathname: string) {
  const rest = pathname.replace(/^\/docs\/?/, "").replace(/\/$/, "");
  return rest;
}

function Sidebar({ slug, onPick }: { slug: string; onPick?: () => void }) {
  return (
    <nav aria-label="Docs pages" className="space-y-6">
      {DOC_GROUPS.map((g) => (
        <div key={g.label}>
          <div className="mb-1.5 px-3 text-[12px] font-medium tracking-[0.02em] text-ink/45 uppercase">{g.label}</div>
          <ul className="space-y-0.5">
            {g.pages.map((p) => {
              const active = p.slug === slug;
              return (
                <li key={p.slug}>
                  <Link
                    href={docHref(p.slug)}
                    onClick={onPick}
                    aria-current={active ? "page" : undefined}
                    className={`block rounded-xl px-3 py-2 text-[14px] tracking-[-0.01em] transition-colors ${active ? "bg-ink/[0.06] font-medium text-ink" : "text-ink/65 hover:bg-well hover:text-ink"}`}
                  >
                    {p.nav}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function DocsShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/docs";
  const slug = currentSlug(pathname);
  const page = DOC_PAGES.find((p) => p.slug === slug);
  const [menu, setMenu] = useState(false);
  const [toc, setToc] = useState<{ id: string; text: string }[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  useEffect(() => setMenu(false), [pathname]);

  useEffect(() => {
    const heads = [...document.querySelectorAll<HTMLElement>("[data-doc-content] h2[id]")];
    setToc(heads.map((h) => ({ id: h.id, text: h.textContent ?? "" })));
    setActiveId(heads[0]?.id ?? null);
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (vis) setActiveId(vis.target.id);
      },
      { rootMargin: "-80px 0px -65% 0px" },
    );
    heads.forEach((h) => io.observe(h));
    window.scrollTo({ top: 0 });
    return () => io.disconnect();
  }, [pathname]);

  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <div aria-hidden className="hero-wash pointer-events-none absolute inset-x-0 top-0 h-[360px] opacity-70" />
      <header className="sticky top-0 z-30 border-b border-ink/[0.06] bg-paper/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <Link href="/" aria-label="Coffer home" className="text-[24px]">
            <Wordmark size={28} />
          </Link>
          <nav className="hidden items-center gap-1 rounded-full bg-well p-1 text-[14px] font-medium sm:flex">
            <Link href="/app" className="rounded-full px-4 py-1.5 text-ink/60 hover:text-ink">Wallet</Link>
            <Link href="/docs" className="rounded-full bg-surface px-4 py-1.5 shadow-sm ring-1 ring-ink/[0.06]">Docs</Link>
          </nav>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href="/app" className="rounded-full bg-ink px-4 py-2 text-[14px] font-medium text-on-ink hover:opacity-85">Launch App</Link>
          </div>
        </div>
      </header>

      {/* Tablet / mobile docs menu */}
      <div className="relative z-20 mx-auto max-w-[1320px] px-5 pt-4 lg:hidden sm:px-8">
        <button
          type="button"
          onClick={() => setMenu((m) => !m)}
          aria-expanded={menu}
          className="flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-full bg-surface px-4 text-[14px] ring-1 ring-inset ring-ink/[0.09]"
        >
          {menu ? <X size={17} /> : <List size={17} />}
          <span className="text-muted">Docs</span>
          <span className="text-ink/30">/</span>
          <span className="min-w-0 flex-1 truncate text-left font-medium">{page?.nav ?? "Overview"}</span>
          <CaretDown size={15} className={`transition-transform ${menu ? "rotate-180" : ""}`} />
        </button>
        {menu && (
          <div className="mt-2 rounded-3xl bg-surface p-3 shadow-[0_20px_50px_-12px_rgba(0,0,0,0.2)] ring-1 ring-ink/[0.07]">
            <Sidebar slug={slug} onPick={() => setMenu(false)} />
          </div>
        )}
      </div>

      <div className="relative z-10 mx-auto grid max-w-[1320px] gap-10 px-5 pt-8 pb-24 sm:px-8 lg:grid-cols-[230px_minmax(0,1fr)] xl:grid-cols-[230px_minmax(0,1fr)_200px]">
        <aside className="hidden lg:block">
          <div className="sticky top-[84px] max-h-[calc(100dvh-100px)] overflow-y-auto pr-2">
            <Sidebar slug={slug} />
          </div>
        </aside>
        <main data-doc-content className="min-w-0">{children}</main>
        <aside className="hidden xl:block">
          {toc.length > 0 && (
            <div className="sticky top-[84px]">
              <div className="mb-2 text-[12px] font-medium tracking-[0.02em] text-ink/45 uppercase">On this page</div>
              <ul className="space-y-0.5 border-l border-ink/[0.08]">
                {toc.map((t) => (
                  <li key={t.id}>
                    <a href={`#${t.id}`} className={`-ml-px block border-l py-1 pl-3 text-[13px] leading-5 ${activeId === t.id ? "border-ink text-ink" : "border-transparent text-ink/55 hover:text-ink"}`}>
                      {t.text}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
