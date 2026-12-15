"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { fmtAmount, isC, isG, short, tokenByContract } from "@/lib/config";
import { auditorView, type AuditRow } from "@/lib/client/auditor";
import { loadViewing, parseViewingHash, type ViewerBalance, type ViewerRow, type ViewingKeys } from "@/lib/client/viewing";
import { Wordmark } from "../brand";
import { Icon } from "../kite/icons";
import { Badge, Card, Empty, Pager, usePaged } from "../kite/ui";
import { ThemeToggle } from "../theme-toggle";
import { AccountAvatar, CopyButton, TxLink, When } from "./bits";
import { TokenLogo } from "./token-ui";
import { mergeAmounts } from "@/lib/client/merge-amounts";

type Mode = { kind: "loading" } | { kind: "missing" } | { kind: "view"; payload: ViewingKeys } | { kind: "auditor"; id: number; key: string };
type Data = { balances: ViewerBalance[] | null; rows: ViewerRow[]; auditorAccounts?: number };

const LABEL: Record<string, string> = {
  deposit: "Shielded", merge: "Moved to spendable", withdraw: "Unshielded", transfer: "Private transfer", spender_transfer: "Private transfer", clawback: "Clawback",
};

/** Public read-only view: decrypts an account's private balances and history in the browser with the key from the link. */
export function ViewingPage({ address }: { address: string }) {
  const [mode, setMode] = useState<Mode>({ kind: "loading" });
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [times, setTimes] = useState<Record<string, string | null>>({});
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const hash = window.location.hash;
    const payload = parseViewingHash(hash);
    const aud = new URLSearchParams(hash.replace(/^#/, "")).get("auditor");
    // Keep the key out of the address bar and browser history once it has been read.
    if (hash) history.replaceState(null, "", window.location.pathname + window.location.search);
    let m: Mode = { kind: "missing" };
    if (payload) m = { kind: "view", payload };
    else if (aud && /^\d+:(0x)?[0-9a-fA-F]{1,64}$/.test(aud)) {
      const [id, key] = aud.split(":");
      m = { kind: "auditor", id: Number(id), key: key! };
    }
    setMode(m);
    if (m.kind === "missing") return;
    void fetch("/api/activity").then((r) => r.json()).then(setTimes).catch(() => undefined);
    const run = async () => {
      try {
        if (m.kind === "view") {
          setData(await loadViewing(address, m.payload));
        } else if (m.kind === "auditor") {
          const res = await auditorView(m.id, m.key);
          const rows: ViewerRow[] = res.rows
            .filter((r: AuditRow) => r.from === address || r.to === address)
            .map((r) => ({ id: r.id, txHash: r.txHash, ledger: r.ledger, token: r.token, type: r.type, from: r.from, to: r.to, amount: r.amount }));
          setData({ balances: null, rows, auditorAccounts: res.accounts });
        }
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Couldn't open this view.");
      }
    };
    void run();
  }, [address]);

  const isSafe = isC(address);
  const validAddr = isG(address) || isSafe;
  const shownRows = (data?.rows ?? []).filter((r) => r.type !== "register");
  const paged = usePaged(shownRows, 8);
  const merges = mergeAmounts((data?.rows ?? []).map((r) => ({ id: r.id, contract: r.token, ledger: r.ledger, type: r.type, from: r.from, to: r.to, account: r.from, amount: r.amount })), address);

  return (
    <div className="relative min-h-dvh overflow-x-clip">
      <div aria-hidden className="hero-wash pointer-events-none absolute inset-x-0 top-0 h-[360px] opacity-70" />
      <header className="relative z-10 border-b border-ink/[0.06] bg-paper/80 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <Link href="/" aria-label="Coffer home" className="text-[24px]"><Wordmark size={28} /></Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Link href="/app" className="rounded-full bg-ink px-4 py-2 text-[14px] font-medium text-on-ink hover:opacity-85">Open Coffer</Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-3xl px-5 pt-8 pb-20 sm:px-8 sm:pt-12">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <AccountAvatar seed={address} size={44} />
            <div className="min-w-0">
              <h1 className="text-[22px] tracking-[-0.03em] sm:text-[26px]">{isSafe ? "Safe" : "Personal wallet"} · read-only view</h1>
              <div className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
                <span className="truncate font-mono" title={address}>{short(address, 6)}</span>
                <CopyButton value={address} label="" />
              </div>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-sky-200 dark:border-pill-blue-line bg-pill-blue-bg px-2.5 py-1 text-[12px] font-medium text-pill-blue"><Icon name="eye" size={13} /> Read-only view — cannot move funds</span>
        </div>

        {!validAddr ? (
          <Card className="p-6 text-center"><Empty title="Not a Stellar address" text="Check that you copied the whole viewing link." /></Card>
        ) : mode.kind === "missing" ? (
          <Card className="p-6 text-center sm:p-8">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-ink/[0.06] text-ink/60"><Icon name="lock-key" size={22} /></span>
            <h2 className="mt-4 text-[20px] tracking-[-0.03em]">This viewing link is missing its decryption key</h2>
            <p className="mx-auto mt-2 max-w-[48ch] text-[14px] leading-5 text-muted">Ask the account owner to copy a fresh read-only viewing link. Make sure you copied the whole link, including the part after #.</p>
          </Card>
        ) : err ? (
          <Card className="p-6 text-center"><Empty title="Couldn't open this view" text={err} /></Card>
        ) : (
          <>
            {mode.kind === "view" && (
              <Card className="overflow-hidden bg-surface/80 backdrop-blur-xl">
                <div className="px-4 py-3 text-[13px] text-muted sm:px-5">Private balances, decrypted in your browser</div>
                {!data ? (
                  <div className="border-t border-ink/[0.06] px-5 py-6 text-[14px] text-muted">Decrypting balances…</div>
                ) : (
                  data.balances!.map((b) => {
                    const t = tokenByContract(b.token);
                    return (
                      <div key={b.token} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 border-t border-ink/[0.06] px-4 py-2 sm:px-5">
                        <TokenLogo symbol={t.symbol} size={32} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14px]">{t.symbol}</div>
                          <div className="truncate text-[12px] text-muted">{t.name}</div>
                        </div>
                        <div className="text-right text-[14px] tabular-nums">
                          {!b.registered ? (
                            <span className="text-muted">Not set up</span>
                          ) : b.spendable === null ? (
                            <span className="text-muted">{b.error ?? "Hidden"}</span>
                          ) : (
                            <>
                              <div>{fmtAmount(b.spendable)} <span className="text-muted">{t.symbol}</span></div>
                              <div className="text-[12px] text-muted">{fmtAmount(b.pending ?? 0n)} pending</div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </Card>
            )}
            {mode.kind === "auditor" && (
              <Card className="p-5 text-[14px] leading-5 text-ink/70">
                Opened with auditor ID {mode.id}. An auditor key shows this account&apos;s private payment amounts. Live balances need the owner&apos;s read-only viewing link.
              </Card>
            )}

            <h2 className="mt-8 mb-3 text-[17px] tracking-[-0.02em]">Private history</h2>
            <Card className="overflow-hidden bg-surface/80 backdrop-blur-xl">
              {!data ? (
                <div className="px-5 py-6 text-[14px] text-muted">Loading history…</div>
              ) : shownRows.length === 0 ? (
                <div className="p-5"><Empty title="No private activity yet" text="Private transfers, shields and unshields for this account show up here." /></div>
              ) : (
                paged.rows.map((r) => {
                  const t = tokenByContract(r.token);
                  const isTransfer = r.type === "transfer" || r.type === "spender_transfer";
                  const outgoing = r.from === address;
                  const other = isTransfer ? (outgoing ? r.to : r.from) : r.type === "deposit" && r.from !== address ? r.from : r.type === "withdraw" ? r.to : null;
                  const label = isTransfer ? (outgoing ? "Sent privately" : "Received privately") : (LABEL[r.type] ?? r.type.replace(/_/g, " "));
                  return (
                    <div key={r.id} className="flex min-h-14 items-center gap-3 border-t border-ink/[0.06] px-4 py-2 first:border-t-0 sm:px-5">
                      <TokenLogo symbol={isTransfer || r.type === "merge" ? t.symbol : t.underlyingSymbol} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px]">{label}</div>
                        <div className="truncate text-[12px] text-muted">
                          {other ? <>{outgoing || r.type === "withdraw" ? "to " : "from "}<span className="font-mono">{short(other, 5)}</span> · </> : null}
                          <When iso={times[r.txHash] ?? null} />
                        </div>
                      </div>
                      <div className="min-w-0 max-w-[40%] truncate text-right text-[14px] tabular-nums">
                        {r.type === "merge" ? (merges[r.id] ? `Moved ${fmtAmount(merges[r.id]!)} ${t.symbol} to spendable` : <span className="text-[13px] text-muted">Moved to spendable</span>) : r.amount === null ? <span className="text-[13px] text-muted">Hidden</span> : `${fmtAmount(r.amount)} ${isTransfer ? t.symbol : t.underlyingSymbol}`}
                      </div>
                      <TxLink hash={r.txHash} />
                    </div>
                  );
                })
              )}
            </Card>
            {data && shownRows.length > 0 && <div className="mt-3"><Pager {...paged} label="transactions" /></div>}
            <p className="mt-4 text-[12px] leading-4 text-muted">Amounts are decrypted on this device with the viewing key from the link. The viewing key can read balances and amounts but can never spend or move funds.</p>
          </>
        )}
      </main>
    </div>
  );
}
