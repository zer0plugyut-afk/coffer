"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { fmtAmount, isC, short } from "@/lib/config";
import { useAccountInfo, useSafesOnRecord, useSession } from "@/lib/client/session";
import { Icon } from "../kite/icons";
import { Badge, Button, Card, Empty, Pager, SectionTitle, usePaged } from "../kite/ui";
import { inputCls } from "../kite/extra";
import { AccountAvatar, Addr } from "./bits";
import { ConnectButton } from "./connect";
import { AppShell } from "./shell";
import { PageEnter } from "../motion";

export function AccountsPage() {
  const router = useRouter();
  const { signer, ready, knownSafes } = useSession();
  const acct = useAccountInfo(signer?.publicKey);
  const onRecord = useSafesOnRecord();
  const [addr, setAddr] = useState("");
  const safes = Array.from(new Set([...knownSafes, ...(onRecord.data ?? []).filter((s) => signer && s.owners.includes(signer.publicKey)).map((s) => s.address)]));
  const p = usePaged(safes, 8);
  const meta = (a: string) => onRecord.data?.find((s) => s.address === a);
  const xlm = acct.data?.balances.find((b) => b.code === "XLM")?.amount;
  const conf = acct.data?.confidential[0];
  const bad = addr.length > 0 && !isC(addr);

  return (
    <AppShell>
      <PageEnter>
      <div className="mx-auto max-w-[880px] pt-10">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[34px] leading-tight tracking-[-0.04em] sm:text-[40px]">Your Accounts & Safes</h1>
            <p className="mt-1 text-[15px] text-muted">Your personal confidential wallet and the Safes you use, on Stellar Testnet.</p>
          </div>
          <Button variant="primary" icon="plus" href="/app/new">
            Create a Safe
          </Button>
        </div>

        <SectionTitle>Personal confidential wallet</SectionTitle>
        <Card className="p-4 sm:p-5">
          {signer ? (
            <Link href="/app/wallet" className="group flex min-w-0 items-center gap-4">
              <AccountAvatar seed={signer.publicKey} size={48} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[16px] tracking-[-0.02em]">
                  Personal wallet <Badge>{signer.kind === "burner" ? "Test key" : signer.kind === "passkey" ? "Passkey" : "Varial Wallet"}</Badge>
                </div>
                <div className="truncate font-mono text-[12px] text-muted">{short(signer.publicKey, 6)}</div>
              </div>
              <div className="hidden text-right sm:block">
                <div className="text-[15px] tabular-nums">{xlm ? `${fmtAmount(xlm)} XLM` : acct.isLoading ? "…" : "0.00 XLM"}</div>
                <div className="text-[12px] text-muted">{conf?.registered ? "Private balance set up" : "Private balance not set up"}</div>
              </div>
              <Icon name="arrow-right" size={18} className="shrink-0 text-ink/35 transition-transform group-hover:translate-x-0.5" />
            </Link>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <p className="min-w-0 flex-1 text-[15px] text-ink/70">{ready ? "Connect a wallet to open your private balance." : "Loading…"}</p>
              {ready && <ConnectButton />}
            </div>
          )}
        </Card>

        <div className="mt-10">
          <SectionTitle>Safes</SectionTitle>
          <Card className="overflow-hidden">
            {safes.length === 0 ? (
              <div className="p-5">
                <Empty title="No Safes yet" text="Create a Safe shared by 2 or 3 co-signers, or open one you already use." />
              </div>
            ) : (
              p.rows.map((a) => {
                const m = meta(a);
                return (
                  <Link key={a} href={`/app/safe/${a}`} className="group flex min-h-16 items-center gap-3 border-t border-ink/[0.06] px-4 py-2.5 first:border-t-0 hover:bg-well/60 sm:px-5">
                    <AccountAvatar seed={a} size={38} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[15px]">{m?.name ?? "Safe"}</div>
                      <div className="truncate font-mono text-[12px] text-muted">{short(a, 6)}</div>
                    </div>
                    {m?.threshold && m.owners.length ? <Badge tone="green">{m.threshold}/{m.owners.length}</Badge> : <Badge>Safe</Badge>}
                    <Icon name="arrow-right" size={18} className="shrink-0 text-ink/35 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                );
              })
            )}
          </Card>
          <div className="mt-3">
            <Pager {...p} label="Safes" />
          </div>
        </div>

        <div className="mt-10">
          <SectionTitle>Add an existing Safe</SectionTitle>
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              if (isC(addr)) router.push(`/app/safe/${addr}`);
            }}
          >
            <input value={addr} onChange={(e) => setAddr(e.target.value.trim())} placeholder="Safe address (C…)" spellCheck={false} aria-label="Safe address" className={`${inputCls} min-w-0 flex-1 font-mono text-[13px]`} />
            <Button type="submit" variant="dark" icon="arrow-right" disabled={!isC(addr)}>
              Open
            </Button>
          </form>
          {bad && <p className="mt-2 text-[13px] text-muted">Safe addresses start with C and are 56 characters long.</p>}
          {signer && (
            <p className="mt-6 text-[12px] text-muted">
              Signed in as <Addr value={signer.publicKey} n={5} className="inline-flex" />
            </p>
          )}
        </div>
      </div>
      </PageEnter>
    </AppShell>
  );
}
