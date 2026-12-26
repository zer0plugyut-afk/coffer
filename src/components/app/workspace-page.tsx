"use client";

import Link from "next/link";
import { useEffect } from "react";
import { isC } from "@/lib/config";
import { useSession } from "@/lib/client/session";
import { AppShell } from "./shell";
import { SafeKeyBanner } from "./safe-ui";
import { WorkspaceView, type Tab } from "./views";
import { PageEnter } from "../motion";

const TABS: Tab[] = ["home", "assets", "transactions", "swap", "earn", "borrow", "address-book", "auditor", "settings"];

export function WorkspacePage({ kind, address, tab }: { kind: "wallet" | "safe"; address?: string; tab?: string }) {
  const { rememberSafe } = useSession();
  const valid = kind === "wallet" || (address && isC(address));
  useEffect(() => {
    if (kind === "safe" && address && isC(address)) rememberSafe(address);
  }, [kind, address, rememberSafe]);
  const t = (TABS.includes(tab as Tab) ? tab : "home") as Tab;
  if (!valid)
    return (
      <AppShell>
        <div className="pt-16 text-center">
          <h1 className="text-[28px] tracking-[-0.03em]">That isn&apos;t a Safe address</h1>
          <p className="mt-2 text-[15px] text-muted">Safe addresses start with C and are 56 characters long.</p>
          <Link href="/app/safes" className="mt-6 inline-flex rounded-full bg-ink px-5 py-2.5 text-[15px] text-on-ink">Back to your accounts</Link>
        </div>
      </AppShell>
    );
  const base = kind === "wallet" ? "/app/wallet" : `/app/safe/${address}`;
  return (
    <AppShell ws={{ kind, address: address ?? null, base }}>
      <PageEnter k={base + "/" + t}>
        {kind === "safe" && address && t !== "settings" && <SafeKeyBanner address={address} />}
        <WorkspaceView ws={{ kind, address: address ?? null, base }} tab={t} />
      </PageEnter>
    </AppShell>
  );
}
