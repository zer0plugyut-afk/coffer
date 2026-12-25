import Link from "next/link";
import { Wordmark } from "./brand";

export function Footer() {
  return (
    <footer className="border-t border-ink/[0.08]">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-6 px-5 py-10 sm:px-10 md:flex-row md:items-center md:justify-between">
        <div>
          <Wordmark size={26} className="text-[24px]" />
          <p className="mt-2 text-[14px] text-ink/55">Private wallet and shared Safe on Stellar.</p>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-2 text-[14px] font-medium text-ink/70">
          <Link href="/app" className="hover:text-ink">Launch App</Link>
          <Link href="/app/new" className="hover:text-ink">Create a Safe</Link>
          <Link href="/docs" className="hover:text-ink">Docs</Link>
        </nav>
        <p className="text-[13px] text-ink/45">Built for Stellar Hacks: Full Orbit. Runs on Stellar testnet.</p>
      </div>
      {/* Oversized footer wordmark, cropped at the baseline like a printed masthead. */}
      <div className="footer-wordmark" aria-hidden="true">
        <span>Coffer</span>
      </div>
    </footer>
  );
}
