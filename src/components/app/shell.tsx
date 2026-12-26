"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useContext, type ReactNode } from "react";
import { short } from "@/lib/config";
import { useSafesOnRecord, useSession } from "@/lib/client/session";
import { Wordmark } from "../brand";
import { RouteCommit, SlidingPill, TransitionLink, useSlidingIndicator } from "../motion";
import { ThemeToggle } from "../theme-toggle";
import { DropItem, DropLabel, DropSep, Dropdown } from "../kite/extra";
import { Icon, type IconName } from "../kite/icons";
import { Segmented } from "../kite/ui";
import { AccountAvatar } from "./bits";
import { WalletPill } from "./connect";
import { NewTxButton } from "./new-tx";

export type Workspace = { kind: "wallet" | "safe"; address: string | null; base: string };
const WsCtx = createContext<Workspace | null>(null);
export const useWorkspace = () => useContext(WsCtx);

const NAV: { seg: string; label: string; icon: IconName; walletOnly?: boolean }[] = [
  { seg: "", label: "Home", icon: "home" },
  { seg: "/assets", label: "Assets", icon: "assets" },
  { seg: "/transactions", label: "Transactions", icon: "list" },
  { seg: "/swap", label: "Swap", icon: "swap", walletOnly: true },
  { seg: "/earn", label: "Earn", icon: "earn", walletOnly: true },
  { seg: "/borrow", label: "Borrow", icon: "borrow", walletOnly: true },
  { seg: "/address-book", label: "Address book", icon: "book" },
  { seg: "/auditor", label: "Auditor & Proofs", icon: "auditor" },
];
const NAV_BOTTOM: { seg: string; label: string; icon: IconName }[] = [{ seg: "/settings", label: "Settings", icon: "settings" }];

/** App frame. With a workspace it adds the sidebar (New transaction + sections) and the account switcher. */
export function AppShell({ children, ws }: { children: ReactNode; ws?: Workspace }) {
  const path = usePathname();
  const active = (seg: string) => (ws ? (seg === "" ? path === ws.base : path.startsWith(ws.base + seg)) : false);
  const navRef = useSlidingIndicator<HTMLElement>([path, ws?.base, ws?.kind], "sidebar");
  const bottomRef = useSlidingIndicator<HTMLElement>([path, ws?.base], "sidebar-bottom");
  const mobileRef = useSlidingIndicator<HTMLElement>([path, ws?.base, ws?.kind], "mobile-tabs");
  return (
    <WsCtx.Provider value={ws ?? null}>
      <div className="min-h-dvh overflow-x-clip bg-paper text-ink">
        <RouteCommit />
        <TopBar ws={ws} />
        <div className="flex">
          {ws && (
            <aside className="app-sidebar sticky top-[72px] hidden h-[calc(100dvh-72px)] w-[17rem] shrink-0 flex-col border-r border-ink/[0.06] p-4 lg:flex">
              <div className="mb-3">
                <NewTxButton />
              </div>
              <nav ref={navRef} className="relative flex flex-1 flex-col gap-1">
                <SlidingPill className="rounded-full bg-well" />
                {NAV.filter((n) => !n.walletOnly || ws.kind === "wallet").map((n) => (
                  <NavItem key={n.seg} href={ws.base + n.seg} label={n.label} icon={n.icon} active={active(n.seg)} />
                ))}
              </nav>
              <nav ref={bottomRef} className="relative flex flex-col gap-1">
                <SlidingPill className="rounded-full bg-well" />
                {NAV_BOTTOM.map((n) => (
                  <NavItem key={n.seg} href={ws.base + n.seg} label={n.label} icon={n.icon} active={active(n.seg)} />
                ))}
                <NavItem href="/app/safes" label="All Safes" icon="vault" active={path.startsWith("/app/safes")} />
                <NavItem href="/" label="Coffer home" icon="arrow-left" active={false} />
              </nav>
            </aside>
          )}
          <div className="min-w-0 flex-1">
            {ws && (
              <div className="border-b border-ink/[0.06] lg:hidden">
                <div className="px-4 pt-3">
                  <NewTxButton compact />
                </div>
                <nav ref={mobileRef} className="relative flex gap-1 overflow-x-auto px-4 py-2">
                  <SlidingPill className="rounded-full bg-ink" />
                  {[...NAV.filter((n) => !n.walletOnly || ws.kind === "wallet"), ...NAV_BOTTOM].map((n) => (
                    <TransitionLink key={n.seg} href={ws.base + n.seg} data-active={active(n.seg) ? "true" : undefined} aria-current={active(n.seg) ? "page" : undefined} className={`press relative z-10 shrink-0 rounded-full px-3.5 py-2 text-[14px] transition-colors ${active(n.seg) ? "text-on-ink" : "text-ink/55"}`}>
                      {n.label}
                    </TransitionLink>
                  ))}
                </nav>
              </div>
            )}
            <main className="app-main mx-auto w-full max-w-[1200px] px-4 pb-16 sm:px-8">{children}</main>
          </div>
        </div>
      </div>
    </WsCtx.Provider>
  );
}

function NavItem({ href, label, icon, active }: { href: string; label: string; icon: IconName; active: boolean }) {
  return (
    <TransitionLink
      href={href}
      data-active={active ? "true" : undefined}
      aria-current={active ? "page" : undefined}
      className={`press relative z-10 flex h-11 items-center gap-3 rounded-full px-3 text-[15px] tracking-[-0.02em] transition-colors ${active ? "text-ink" : "text-ink/[0.56] hover:bg-ink/[0.03] hover:text-ink"}`}
    >
      <Icon name={icon} size={22} />
      {label}
    </TransitionLink>
  );
}

function TopBar({ ws }: { ws?: Workspace }) {
  const { view, setView } = useSession();
  return (
    <header className="app-topbar sticky top-0 z-40 flex h-[72px] items-center justify-between gap-2 border-b border-ink/[0.06] bg-paper/90 pr-3 pl-4 backdrop-blur-xl sm:pl-6">
      <div className="flex min-w-0 items-center gap-3">
        <Link href="/app" aria-label="Coffer: your accounts" className="shrink-0 text-[22px]">
          <Wordmark size={26} className={ws ? "[&>span:last-child]:hidden sm:[&>span:last-child]:inline" : ""} />
        </Link>
        {ws && <Switcher ws={ws} />}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="hidden items-center gap-1.5 rounded-full bg-well px-3 py-1.5 text-[13px] text-ink/70 md:inline-flex">
          <span className="h-1.5 w-1.5 rounded-full bg-[#05a800]" />
          Testnet
        </span>
        {ws && (
          <span className="hidden md:block">
            <Segmented options={["Private", "Public"] as const} value={view} onChange={setView} label="Balance view" />
          </span>
        )}
        <ThemeToggle />
        <WalletPill />
      </div>
    </header>
  );
}

function Switcher({ ws }: { ws: Workspace }) {
  const router = useRouter();
  const { signer, knownSafes } = useSession();
  const onRecord = useSafesOnRecord();
  const meta = (a: string) => onRecord.data?.find((s) => s.address === a);
  const label = ws.kind === "wallet" ? "Personal wallet" : (meta(ws.address ?? "")?.name ?? "Safe");
  const seed = ws.address ?? "wallet";
  const m = ws.kind === "safe" ? meta(ws.address ?? "") : undefined;
  return (
    <Dropdown
      trigger={
        <button type="button" className="flex h-10 min-w-0 cursor-pointer items-center gap-2 rounded-full bg-surface py-0 pr-3 pl-1.5 ring-1 ring-inset ring-ink/[0.06] shadow-[0_2px_2px_rgba(0,0,0,0.04)] outline-none">
          <AccountAvatar seed={seed} size={28} />
          <span className="min-w-0 text-left leading-tight">
            <span className="block max-w-[120px] truncate text-[13px] tracking-[-0.02em] sm:max-w-[160px]">{label}</span>
            {ws.address && <span className="hidden font-mono text-[11px] text-muted sm:block">{short(ws.address)}</span>}
          </span>
          <span className="rounded-full bg-ink px-1.5 py-0.5 text-[11px] text-on-ink tabular-nums">{ws.kind === "wallet" ? "1/1" : m?.threshold && m.owners.length ? `${m.threshold}/${m.owners.length}` : "Safe"}</span>
          <Icon name="caret" size={14} className="text-ink/45" />
        </button>
      }
    >
      <DropLabel>Personal</DropLabel>
      <DropItem onSelect={() => router.push("/app/wallet")} right={ws.kind === "wallet" ? <Icon name="check" size={15} className="text-[#05a800]" /> : null}>
        <span className="flex items-center gap-2.5">
          <AccountAvatar seed={signer?.publicKey ?? "wallet"} size={24} />
          <span className="min-w-0">
            <span className="block truncate">Personal wallet</span>
            {signer && <span className="block font-mono text-[11px] text-muted">{short(signer.publicKey, 5)}</span>}
          </span>
        </span>
      </DropItem>
      {knownSafes.length > 0 && <DropLabel>Safes</DropLabel>}
      {knownSafes.map((s) => (
        <DropItem key={s} onSelect={() => router.push(`/app/safe/${s}`)} right={s === ws.address ? <Icon name="check" size={15} className="text-[#05a800]" /> : null}>
          <span className="flex items-center gap-2.5">
            <AccountAvatar seed={s} size={24} />
            <span className="min-w-0">
              <span className="block truncate">{meta(s)?.name ?? "Safe"}</span>
              <span className="block font-mono text-[11px] text-muted">{short(s, 5)}</span>
            </span>
          </span>
        </DropItem>
      ))}
      <DropSep />
      <DropItem icon="plus" onSelect={() => router.push("/app/new")}>
        Create a Safe
      </DropItem>
      <DropItem icon="vault" onSelect={() => router.push("/app/safes")}>
        All accounts and Safes
      </DropItem>
    </Dropdown>
  );
}
