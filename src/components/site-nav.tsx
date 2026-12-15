"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Wordmark } from "./brand";
import { ThemeToggle } from "./theme-toggle";

const LINKS = [
  { href: "/#features", label: "Features" },
  { href: "/#how", label: "How it works" },
  { href: "/#compliance", label: "Compliance" },
  { href: "/docs", label: "Docs" },
];

export function SiteNav() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <div className="fixed inset-x-0 top-0 z-50 flex justify-center px-3 pt-3 sm:px-5">
      <header
        className={`flex w-full items-center justify-between transition-all duration-300 ease-out ${
          scrolled
            ? "max-w-[920px] rounded-2xl border border-ink/[0.08] bg-surface/85 py-2 pr-2 pl-4 shadow-[0_12px_32px_-16px_rgba(0,0,0,0.25)] backdrop-blur-xl"
            : "max-w-[1320px] rounded-2xl border border-transparent py-3 pr-1 pl-2 sm:px-5"
        }`}
      >
        <Link href="/" aria-label="Coffer home" className="text-[26px]">
          <Wordmark size={scrolled ? 26 : 30} />
        </Link>
        <nav className="hidden items-center gap-7 text-[15px] font-medium md:flex">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} className="hover:opacity-60">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <Link href="/app" className="rounded-full bg-ink px-5 py-2.5 text-[15px] font-medium text-on-ink hover:bg-ink/80">
            Launch App
          </Link>
        </div>
      </header>
    </div>
  );
}
