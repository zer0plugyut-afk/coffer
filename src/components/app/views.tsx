"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AUDITOR_ID, BORROW_USDC_TOKEN, BORROW_BLEND_USDC_TOKEN, BORROW_USDC_TOKENS, isBorrowUsdc, CONTRACTS, DEFAULT_TOKENS, OPERATOR, fmtAmount, isG, short, tokenByContract, type TokenInfo } from "@/lib/config";
import { friendlyError, type Phase, type PrivateAccount, type PrivateView } from "@/lib/client/engine";
import { burnerSecret } from "@/lib/client/signers";
import { passkeyRecoverySecret, removePasskeyWallet } from "@/lib/client/passkey-wallet";
import {
  useAccountInfo, usePrivateViews, useRefreshAll, useSafe, useSafePrivateViews, useSession, useTokens, useTransferAmounts, type IndexedEvent,
} from "@/lib/client/session";
import type { UseQueryResult } from "@tanstack/react-query";
import { Field, Modal, inputCls } from "../kite/extra";
import { Icon, type IconName } from "../kite/icons";
import { Badge, Button, Card, Empty, PageTitle, Pager, SectionTitle, Segmented, StatusNote, usePaged } from "../kite/ui";
import { AccountAvatar, Addr, AuditorAvatar, CopyButton, PersonAvatar, TxLink, When } from "./bits";
import { ConnectButton } from "./connect";
import { FaucetList, FundButton, TxModal, type TxKind } from "./new-tx";
import { TokenLogo, tokenName } from "./token-ui";
import { AuditorConsole, ShareProofModal } from "./proofs";
import { SharePaymentProofs, ShareViewingAccess } from "./auditor-share";
import { CosignerManager, InviteLinkCard, ProposalList, Signers, UnlockSafe } from "./safe-ui";
import { AssetMenu, PortfolioCard, PriceCell, PriceChart } from "./portfolio";
import { mergeAmounts, type MergeEvent } from "@/lib/client/merge-amounts";
import type { Workspace } from "./shell";
import { SwapView } from "./swap";
import { RollingNumber } from "../motion";
import { EarnView } from "./earn";
import { BorrowView } from "./borrow";
import { fetchBorrow } from "@/lib/client/borrow";
import type { BorrowLoan, LoanEvent } from "@/lib/borrow-core";

const signerLabel = (kind?: string) => (kind === "burner" ? "Test key in this browser" : kind === "passkey" ? "Passkey wallet" : "Varial Wallet");

export type Tab = "home" | "assets" | "transactions" | "swap" | "earn" | "borrow" | "address-book" | "auditor" | "settings";

/** Picks the account the workspace looks at, then the tab. */
export function WorkspaceView({ ws, tab }: { ws: Workspace; tab: Tab }) {
  const { signer, ready } = useSession();
  // Disconnected visitors see the full wallet with empty balances; actions ask them to connect.
  const subject = (ws.kind === "wallet" ? (signer?.publicKey ?? "") : ws.address) ?? "";
  if (tab === "address-book") return <AddressBook />;
  if (tab === "auditor") return <Auditor ws={ws} />;
  if (ws.kind === "wallet" && !signer && !ready) return <div className="pt-10 text-[14px] text-muted">Loading…</div>;
  if (tab === "settings" && ws.kind === "wallet" && !signer)
    return (
      <div className="pt-8">
        <PageTitle>Settings</PageTitle>
        <Card className="max-w-[520px] p-6">
          <p className="text-[15px] leading-6 text-ink/70">Connect a wallet to see your account settings and keys.</p>
          <div className="mt-5"><ConnectButton size="md" variant="primary" /></div>
        </Card>
      </div>
    );
  if (tab === "settings") return ws.kind === "safe" ? <SafeSettings ws={ws} /> : <Settings subject={subject} />;
  if (tab === "assets") return <Assets ws={ws} subject={subject} />;
  if (tab === "transactions") return <Transactions ws={ws} subject={subject} />;
  if (tab === "earn") return ws.kind === "wallet" ? <EarnView subject={subject} /> : <Home ws={ws} subject={subject} />;
  if (tab === "borrow") return ws.kind === "wallet" ? <BorrowView subject={subject} /> : <Home ws={ws} subject={subject} />;
  if (tab === "swap") return ws.kind === "wallet" ? <SwapView subject={subject} /> : <Home ws={ws} subject={subject} />;
  return <Home ws={ws} subject={subject} />;
}

/* ───────────── Shared bits ───────────── */

/** The private side of the current workspace across every token: the personal wallet, or an unlocked Safe. */
function usePrivate(ws: Workspace): {
  account: PrivateAccount | null;
  /** Private view per confidential token contract. */
  views: Record<string, PrivateView> | undefined;
  /** Private account per token, used to decrypt transfer amounts. */
  accounts: Record<string, PrivateAccount>;
  unlocked: boolean;
  mine: boolean;
  loading: boolean;
  /** Personal wallet only: whether this token's private key is open in this tab. */
  opened?: (token: string) => boolean;
  /** Tokens whose balance read failed. */
  failed?: Record<string, boolean>;
  retry?: () => void;
} {
  const { wallet, wallets } = useSession();
  const safe = useSafe(ws.kind === "safe" ? ws.address : null);
  const walletAll = usePrivateViews();
  const safeAll = useSafePrivateViews(safe.session);
  if (ws.kind === "wallet") {
    const accounts: Record<string, PrivateAccount> = {};
    for (const [t, w] of Object.entries(wallets)) accounts[t] = w.account;
    return {
      account: wallet?.account ?? null, views: walletAll.data, accounts, unlocked: Object.keys(wallets).length > 0, mine: true, loading: walletAll.isLoading,
      opened: (t) => !!wallets[t], failed: walletAll.failed, retry: walletAll.retry,
    };
  }
  const accounts: Record<string, PrivateAccount> = {};
  if (safe.session) for (const t of DEFAULT_TOKENS) accounts[t.contract] = safe.session.accountFor(t.contract);
  return { account: safe.session?.account ?? null, views: safeAll.data, accounts, unlocked: !!safe.session, mine: safe.isOwner, loading: safeAll.isLoading };
}

/** Transfer amounts for every token, decrypted on this device: tx hash → stroops. */
function useAllTransferAmounts(accounts: Record<string, PrivateAccount>) {
  const list = DEFAULT_TOKENS.map((t) => accounts[t.contract] ?? null);
  const r0 = useTransferAmounts(list[0] ?? null);
  const r1 = useTransferAmounts(list[1] ?? null);
  const r2 = useTransferAmounts(list[2] ?? null);
  const r3 = useTransferAmounts(list[3] ?? null);
  const r4 = useTransferAmounts(list[4] ?? null);
  const r5 = useTransferAmounts(accounts[BORROW_USDC_TOKEN.contract] ?? null);
  const r6 = useTransferAmounts(accounts[BORROW_BLEND_USDC_TOKEN.contract] ?? null);
  return { ...(r0.data ?? {}), ...(r1.data ?? {}), ...(r2.data ?? {}), ...(r3.data ?? {}), ...(r4.data ?? {}), ...(r5.data ?? {}), ...(r6.data ?? {}) } as Record<string, string>;
}

function useNewTx() {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<TxKind | null>(null);
  const [token, setToken] = useState<string | null>(null);
  return {
    modal: <TxModal open={open} onOpenChange={setOpen} kind={kind} setKind={setKind} initialToken={token} />,
    start: (k: TxKind, t?: string) => (setToken(t ?? null), setKind(k), setOpen(true)),
  };
}

type StartTx = (k: TxKind, t?: string) => void;

/** Actions for one token, from the three-dot menu at the end of its row. The existing flows handle setup/unlock. */
function AssetActions({ ws, token, start }: { ws: Workspace; token: string; start: StartTx }) {
  const { view } = useSession();
  const safe = useSafe(ws.kind === "safe" ? ws.address : null);
  const { signer } = useSession();
  const canAct = ws.kind === "wallet" ? !!signer : safe.isOwner;
  if (!canAct) return null;
  const items =
    view === "Public"
      ? [
          { label: "Shield", icon: "shield" as IconName, onSelect: () => start("shield", token) },
          { label: "Send privately", icon: "lock" as IconName, onSelect: () => start("send", token) },
          { label: "Send publicly", icon: "send" as IconName, onSelect: () => start("public-send", token) },
        ]
      : [
          { label: "Send privately", icon: "lock" as IconName, onSelect: () => start("send", token) },
          { label: "Shield", icon: "shield" as IconName, onSelect: () => start("shield", token) },
          { label: "Unshield", icon: "unlock" as IconName, onSelect: () => start("unshield", token) },
        ];
  return <AssetMenu items={items} />;
}

/** Every sealed amount id on the Home and Assets pages. */
const ALL_REVEAL_KEYS = [
  "pending:circle-usdc", "a:circle-usdc", "a:spend:circle-usdc", "a:pend:circle-usdc",
  "total", "public", "pending", "pf:private",
  ...DEFAULT_TOKENS.flatMap((t) => [
    `total:${t.symbol}`, `public:${t.underlyingSymbol}`, `pending:${t.symbol}`,
    t.symbol === "cXLM" ? "a:spend" : `a:spend:${t.symbol}`,
    t.symbol === "cXLM" ? "a:pend" : `a:pend:${t.symbol}`,
    t.underlyingSymbol === "XLM" ? "a:xlm" : `a:${t.underlyingSymbol}`,
    `a:${t.underlyingSymbol}`,
  ]),
];

/** Reveal all: when private balances are locked, unlocks them and reveals every amount; otherwise toggles hide/reveal. */
function RevealAllButton({ ws, asButton }: { ws: Workspace; asButton?: boolean }) {
  const { revealAll, revealed, toggleReveal, view, unlock, unlockToken } = useSession();
  const priv = usePrivate(ws);
  const onClick = () => {
    const locked = view === "Private" && !priv.unlocked;
    if (locked && ws.kind === "wallet") {
      for (const t of DEFAULT_TOKENS) void unlockToken(t.contract);
      void unlock();
      for (const k of ALL_REVEAL_KEYS) if (!revealed.has(k)) toggleReveal(k);
      return;
    }
    if (locked && ws.kind === "safe") {
      for (const k of ALL_REVEAL_KEYS) if (!revealed.has(k)) toggleReveal(k);
      return;
    }
    revealAll(ALL_REVEAL_KEYS);
  };
  if (asButton) return <Button size="sm" icon="eye" onClick={onClick}>Reveal all</Button>;
  return (
    <button type="button" onClick={onClick} className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] text-muted hover:text-ink">
      <Icon name="eye" size={15} /> Reveal all
    </button>
  );
}

/** A token whose private key isn't open in this tab yet (Varial Wallet asks for a signature the first time). */
function TokenUnlockButton({ token }: { token: string }) {
  const { unlockToken, signer } = useSession();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setErr(null);
    setBusy(true);
    try {
      const w = await unlockToken(token);
      if (!w) setErr("Couldn't unlock this balance.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center justify-end gap-2" title={signer?.kind === "varial" ? "Varial Wallet asks you to sign a short message twice. Nothing is sent." : undefined}>
      <span className="inline-flex items-center gap-1.5 text-[14px] text-muted"><Icon name="lock" size={14} /> Locked</span>
      <Button variant="dark" size="sm" icon="lock-key" loading={busy} onClick={() => void go()}>Unlock</Button>
      {err && <StatusNote tone="err" className="w-full">{err}</StatusNote>}
    </span>
  );
}

function ReadFailed({ retry }: { retry?: () => void }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="text-[14px] text-muted">Couldn&apos;t read</span>
      {retry && <Button size="sm" icon="refresh" onClick={retry}>Retry</Button>}
    </span>
  );
}

const SETUP_TEXT: Partial<Record<Phase, string>> = { proving: "Making proof…", signing: "Confirm in wallet…", submitting: "Sending…" };

/** Inline Set up for one confidential token that isn't registered yet. */
function SetupButton({ ws, token }: { ws: Workspace; token: string }) {
  const { wallets, unlockToken } = useSession();
  const refresh = useRefreshAll();
  const qc = useQueryClient();
  const tx = useNewTx();
  const [phase, setPhase] = useState<Phase | "opening" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const t = tokenByContract(token);
  if (ws.kind === "safe") {
    return (
      <>
        {tx.modal}
        <Button variant="dark" size="sm" icon="shield" onClick={() => tx.start("shield")}>Set up</Button>
      </>
    );
  }
  const go = async () => {
    setErr(null);
    setPhase("opening");
    try {
      const w = wallets[token] ?? (await unlockToken(token));
      if (!w) { setPhase(null); return; }
      const v = await w.view().catch(() => null);
      if (!v?.registered) await w.register((p) => setPhase(p));
      refresh();
      void qc.invalidateQueries();
    } catch (e) {
      setErr(friendlyError(e));
    }
    setPhase(null);
  };
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center justify-end gap-2">
      <span className="text-[14px] text-muted">Not set up</span>
      <Button variant="dark" size="sm" icon="shield" loading={phase !== null} onClick={() => void go()}>
        {phase && phase !== "opening" && phase !== "done" ? (SETUP_TEXT[phase] ?? `Set up ${t.symbol}`) : "Set up"}
      </Button>
      {err && <StatusNote tone="err" className="w-full">{err}</StatusNote>}
    </span>
  );
}

function Sealed({ id, value, unit, big }: { id: string; value: string | null; unit: string; big?: boolean }) {
  const { revealed, toggleReveal } = useSession();
  const on = revealed.has(id);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <span className={`min-w-0 truncate tabular-nums transition-[filter] ${big ? "text-[34px] leading-none tracking-[-0.04em] sm:text-[40px]" : "text-[15px]"} ${on || value === null ? "" : "blur-[7px] select-none"}`} aria-label={on ? undefined : "Hidden amount"}>
        {value === null ? "—" : <RollingNumber value={value} revealed={on} />} <span className={`${big ? "text-[16px]" : "text-[13px]"} text-ink/50`}>{unit}</span>
      </span>
      {value !== null && (
        <button type="button" onClick={() => toggleReveal(id)} aria-label={on ? "Hide amount" : "Show amount"} className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-full text-ink/45 hover:bg-well hover:text-ink">
          <Icon name={on ? "eye-off" : "eye"} size={16} />
        </button>
      )}
    </span>
  );
}

function UnlockCta({ ws, compact }: { ws: Workspace; compact?: boolean }) {
  const { unlock, unlocking, unlockError, signer } = useSession();
  if (ws.kind === "safe") return <UnlockSafe address={ws.address!} compact />;
  return (
    <div className={compact ? "" : "mt-1"}>
      <Button variant="dark" size="sm" icon="lock-key" loading={unlocking} onClick={() => void unlock()}>
        Unlock private balance
      </Button>
      {!compact && signer?.kind === "varial" && <p className="mt-2 text-[12px] text-muted">Varial Wallet asks you to sign a short message twice. Nothing is sent.</p>}
      {unlockError && <StatusNote tone="err" className="mt-2">{unlockError}</StatusNote>}
    </div>
  );
}

const EV: Record<string, { label: string; icon: IconName }> = {
  register: { label: "Set up private balance", icon: "shield" },
  deposit: { label: "Shielded", icon: "deposit" },
  transfer: { label: "Private transfer", icon: "lock" },
  spender_transfer: { label: "Private transfer", icon: "lock" },
  merge: { label: "Moved to spendable", icon: "merge" },
  withdraw: { label: "Unshielded", icon: "receive" },
  clawback: { label: "Clawback", icon: "warn" },
};

function EventRow({ e, me, account, amounts, accountsFor, merges }: { e: IndexedEvent; me: string; account: PrivateAccount | null; amounts?: Record<string, string>; accountsFor?: Record<string, PrivateAccount>; merges?: Record<string, string | null> }) {
  const { notes, nameOf } = useSession();
  const [share, setShare] = useState(false);
  const meta = EV[e.type] ?? { label: e.type.replace(/_/g, " "), icon: "info" as IconName };
  const isTransfer = e.type === "transfer" || e.type === "spender_transfer";
  const outgoing = isTransfer && e.from === me;
  const other = isTransfer ? (outgoing ? e.to : e.from) : e.type === "deposit" && e.from !== me ? e.from : null;
  const tag = e.tag;
  const venueName = tag?.venue === "xoxno" ? "XOXNO" : "Blend";
  const label = tag
    ? tag.kind === "swap"
      ? (tag.pair ? "Swap " + tag.pair[0] + " → " + tag.pair[1] : "Swap")
      : tag.kind === "earn_deposit"
        ? "Earn deposit"
        : tag.kind === "earn_withdraw"
          ? "Earn withdrawal"
          : tag.kind === "borrow_open"
            ? `Borrow · ${venueName}${tag.pair ? " (" + tag.pair[0] + " → " + tag.pair[1] + ")" : ""}`
            : tag.kind === "borrow_topup"
              ? `Collateral top-up · ${venueName}`
              : tag.kind === "borrow_repay"
                ? `Repay loan · ${venueName}`
                : `Loan payout · ${venueName}`
    : isTransfer ? (outgoing ? "Sent privately" : "Received privately") : e.type === "deposit" && e.from !== me ? "Shielded in" : meta.label;
  const decrypted = amounts?.[e.txHash];
  const tk = tokenByContract(e.contract);
  const merged = e.type === "merge" ? merges?.[e.id] ?? null : null;
  const amount = e.type === "merge" ? (merged ? `Moved ${fmtAmount(merged)} ${tk.symbol} to spendable` : "") : e.amount ? `${fmtAmount(e.amount)} ${tk.underlyingSymbol}` : isTransfer ? (decrypted ? `${fmtAmount(decrypted)} ${tk.symbol}` : (notes[e.txHash] ?? null)) : "";
  const shareAccount = accountsFor?.[e.contract] ?? account;
  return (
    <div className="flex min-h-14 items-center gap-3 border-t border-ink/[0.06] px-4 py-2 first:border-t-0 sm:px-5">
      <span className="relative grid h-9 w-9 shrink-0 place-items-center">
        <TokenLogo symbol={isTransfer || e.type === "register" || e.type === "merge" ? tk.symbol : tk.underlyingSymbol} size={36} />
        <span className="absolute -right-1 -bottom-1 grid h-[18px] w-[18px] place-items-center rounded-full bg-surface text-ink/70 ring-1 ring-ink/[0.08]">
          <Icon name={tag ? (tag.kind === "swap" ? "swap" : tag.kind === "earn_deposit" ? "earn" : tag.kind === "earn_withdraw" ? "export" : "borrow") : isTransfer ? (outgoing ? "up" : "down") : meta.icon} size={11} />
        </span>
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] tracking-[-0.01em]">{label}</div>
        <div className="truncate text-[12px] text-muted">
          {tag ? (
            <>{tag.kind === "swap"
    ? (outgoing ? "You sold" : "You received")
    : tag.kind === "earn_deposit"
      ? (outgoing ? "Sent to Earn" : "Shares received")
      : tag.kind === "earn_withdraw"
        ? (outgoing ? "Shares sent to Earn" : "XLM back from Earn")
        : tag.kind === "borrow_open"
          ? "Encrypted collateral posted"
          : tag.kind === "borrow_topup"
            ? "Added encrypted collateral"
            : tag.kind === "borrow_repay"
              ? "Encrypted loan repayment"
              : "Encrypted loan received"} · </>
          ) : other ? (
            <>
              {outgoing ? "to " : "from "}
              <span className="font-mono">{nameOf(other) ?? short(other, 5)}</span> ·{" "}
            </>
          ) : null}
          <When iso={e.closedAt} />
        </div>
      </div>
      <div className="hidden min-w-0 max-w-[40%] truncate text-right text-[14px] tabular-nums sm:block">
        {amount === null ? <span className="inline-flex items-center gap-1 text-muted"><Icon name="lock" size={13} />Hidden</span> : amount}
      </div>
      {isTransfer && shareAccount && (
        <>
          <button type="button" onClick={() => setShare(true)} aria-label="Share proof" title="Share proof" className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-ink/50 hover:bg-well hover:text-ink">
            <Icon name="proof" size={16} />
          </button>
          <ShareProofModal open={share} onOpenChange={setShare} account={shareAccount} txHash={e.txHash} ledger={e.ledger} />
        </>
      )}
      <TxLink hash={e.txHash} />
    </div>
  );
}

function BorrowActivityRow({ loan, ev }: { loan: BorrowLoan; ev: LoanEvent }) {
  const venueLabel = loan.venue === "xoxno" ? "XOXNO" : "Blend";
  const label =
    ev.kind === "open"
      ? `Borrow · ${venueLabel} (c${loan.collateralAsset} → c${loan.debtAsset})`
      : ev.kind === "topup"
        ? `Collateral top-up · ${venueLabel}`
        : `Repay loan · ${venueLabel}`;
  const sym = ev.kind === "repay" ? `c${loan.debtAsset}` : `c${loan.collateralAsset}`;
  const tone =
    ev.status === "settled" ? "green" : ev.status === "rejected" ? "red" : "amber";
  const statusLabel =
    ev.status === "settled" ? "Settled" : ev.status === "rejected" ? "Rejected" : ev.status === "batched" ? "Settling" : "Batching";
  const iso = new Date(ev.createdAt).toISOString();
  return (
    <div className="flex min-h-14 items-center gap-3 border-t border-ink/[0.06] px-4 py-2 first:border-t-0 sm:px-5">
      <span className="relative grid h-9 w-9 shrink-0 place-items-center">
        <TokenLogo symbol={sym} size={36} />
        <span className="absolute -right-1 -bottom-1 grid h-[18px] w-[18px] place-items-center rounded-full bg-surface text-ink/70 ring-1 ring-ink/[0.08]">
          <Icon name="borrow" size={11} />
        </span>
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Link href="/app/wallet/borrow" className="truncate text-[14px] tracking-[-0.01em] hover:underline">
            {label}
          </Link>
          <Badge tone={tone}>{statusLabel}</Badge>
        </div>
        <div className="truncate text-[12px] text-muted">
          {ev.kind === "open"
            ? `${fmtAmount(BigInt(loan.collateralAmount))} c${loan.collateralAsset} → ${fmtAmount(BigInt(loan.debtAmount))} c${loan.debtAsset}`
            : ev.kind === "topup"
              ? `Added ${fmtAmount(BigInt(ev.amount))} c${loan.collateralAsset}`
              : `Repaid ${fmtAmount(BigInt(ev.amount))} c${loan.debtAsset}`}{" "}
          · <When iso={iso} />
        </div>
      </div>
      <div className="hidden min-w-0 max-w-[30%] truncate text-right text-[14px] tabular-nums sm:block">
        {fmtAmount(BigInt(ev.amount))} {sym}
      </div>
      <TxLink hash={ev.settleTx ?? ev.txHash} />
    </div>
  );
}

type MergedActivity =
  | { kind: "event"; ts: number; key: string; e: IndexedEvent }
  | { kind: "borrow"; ts: number; key: string; loan: BorrowLoan; ev: LoanEvent };

function ActivityList({ ws, subject, limit }: { ws: Workspace; subject: string; limit?: number }) {
  const acct = useAccountInfo(subject);
  const borrowQ = useQuery({
    queryKey: ["borrow", subject],
    queryFn: () => fetchBorrow(subject),
    enabled: ws.kind === "wallet" && isG(subject),
    staleTime: 15_000,
  });
  const priv = usePrivate(ws);
  const amounts = useAllTransferAmounts(priv.accounts);
  const events = acct.data?.events ?? [];
  const merges = mergeAmounts(
    events.map((e): MergeEvent => ({ id: e.id, contract: e.contract, ledger: e.ledger, type: e.type, from: e.from, to: e.to, account: e.account, amount: e.amount !== null ? BigInt(e.amount) : (amounts[e.txHash] !== undefined ? BigInt(amounts[e.txHash]!) : null) })),
    subject,
  );
  const indexedHashes = new Set(events.map((e) => e.txHash));
  const merged: MergedActivity[] = [
    ...events.map((e): MergedActivity => ({
      kind: "event",
      ts: e.closedAt ? Date.parse(e.closedAt) : 0,
      key: e.id,
      e,
    })),
    ...(borrowQ.data?.loans ?? []).flatMap((loan) =>
      (loan.events ?? [])
        .filter((ev) => !indexedHashes.has(ev.txHash))
        .map((ev): MergedActivity => ({
          kind: "borrow",
          ts: ev.createdAt,
          key: `borrow-${ev.id}`,
          loan,
          ev,
        })),
    ),
  ].sort((a, b) => b.ts - a.ts);

  const p = usePaged(merged, 8);
  const rows = limit ? merged.slice(0, limit) : p.rows;
  return (
    <>
      <Card className="overflow-hidden">
        {acct.isLoading ? (
          <p className="p-5 text-[14px] text-muted">Loading activity…</p>
        ) : merged.length === 0 ? (
          <div className="p-5"><Empty title="No activity yet" text="Private balance activity from the last 7 days shows up here." /></div>
        ) : (
          rows.map((item) =>
            item.kind === "event" ? (
              <EventRow key={item.key} e={item.e} me={subject} account={priv.account} amounts={amounts} accountsFor={priv.accounts} merges={merges} />
            ) : (
              <BorrowActivityRow key={item.key} loan={item.loan} ev={item.ev} />
            ),
          )
        )}
      </Card>
      {!limit && <div className="mt-3"><Pager {...p} label="transactions" /></div>}
    </>
  );
}

/* ───────────── Home ───────────── */

function Home({ ws, subject }: { ws: Workspace; subject: string }) {
  const { signer } = useSession();
  const acct = useAccountInfo(subject);
  const safe = useSafe(ws.kind === "safe" ? subject : null);
  const priv = usePrivate(ws);
  const tx = useNewTx();
  const isWallet = ws.kind === "wallet";
  const registered = acct.data?.confidential.some((c) => c.registered);
  const { view } = useSession();
  const showPriv = view === "Private";
  const views = priv.views;
  const assetTokens = isWallet ? [...DEFAULT_TOKENS, ...BORROW_USDC_TOKENS] : DEFAULT_TOKENS;
  const pendingTokens = assetTokens.filter((t) => (views?.[t.contract]?.pending ?? 0n) > 0n);
  const actions: { k: TxKind; label: string; icon: IconName }[] = [
    { k: "send", label: "Send privately", icon: "lock" },
    { k: "shield", label: "Shield", icon: "shield" },
    { k: "merge", label: "Merge pending", icon: "merge" },
    { k: "unshield", label: "Unshield", icon: "unlock" },
    ...(isWallet ? [{ k: "fund" as TxKind, label: "Receive", icon: "receive" as IconName }] : [{ k: "public-send" as TxKind, label: "Send publicly", icon: "send" as IconName }, { k: "fund" as TxKind, label: "Add funds", icon: "receive" as IconName }]),
  ];
  return (
    <div className="pt-8">
      {tx.modal}
      <PageTitle>{isWallet ? "Personal wallet" : safe.name}</PageTitle>
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <Card className="p-5 sm:p-6">
          {isWallet && !signer ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex min-w-0 items-center gap-3">
                <AccountAvatar seed="wallet" size={44} />
                <div className="min-w-0">
                  <div className="text-[15px]">Not connected</div>
                  <div className="text-[12px] text-muted">Connect a wallet to see your address and balances.</div>
                </div>
              </div>
              <ConnectButton variant="primary" />
            </div>
          ) : (
          <div className="flex min-w-0 items-center gap-3">
            <AccountAvatar seed={subject} size={44} />
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[15px]">
                {isWallet ? signerLabel(signer?.kind) : "Confidential Safe"}
                {!isWallet && safe.threshold ? <Badge tone="green">{safe.threshold} of {safe.owners.length}</Badge> : null}
              </div>
              <Addr value={subject} />
            </div>
          </div>
          )}
          <div className="mt-6 text-[13px] text-muted">{showPriv ? "Private balance" : "Public balance"}</div>
          <div className="mt-1 min-h-[46px]">
            {showPriv ? (
              isWallet && !signer ? (
                <span className="text-[34px] leading-none tracking-[-0.04em] text-muted sm:text-[40px]">—</span>
              ) : !priv.unlocked ? (
                priv.mine || !isWallet ? <UnlockCta ws={ws} /> : <span className="inline-flex items-center gap-2 text-[15px] text-ink/70"><Icon name="lock" size={16} /> {registered ? "Encrypted. Only this Safe's co-signers can read it." : "No private balance yet."}</span>
              ) : views ? (
                <BalanceChips ws={ws} items={DEFAULT_TOKENS.map((t) => { const v = views[t.contract]; const reg = acct.data?.confidential.find((c) => c.token === t.contract)?.registered; return { id: `total:${t.symbol}`, symbol: t.symbol, token: (v ? !v.registered : reg === false) ? t.contract : undefined, value: v ? (v.registered ? fmtAmount(v.spendable + v.pending) : null) : reg === false ? null : "…" }; })} />
              ) : priv.failed && Object.keys(priv.failed).length > 0 ? (
                <ReadFailed retry={priv.retry} />
              ) : (
                <span className="text-[14px] text-muted">Reading the private balances…</span>
              )
            ) : (
              <BalanceChips items={DEFAULT_TOKENS.map((t) => { const b = acct.data?.balances.find((x) => x.code === t.underlyingSymbol && !x.issuer); return { id: `public:${t.underlyingSymbol}`, symbol: t.underlyingSymbol, value: acct.data ? fmtAmount(b?.amount ?? "0") : null }; })} />
            )}
          </div>
          {(isWallet || safe.isOwner) && (
            <div className="mt-6 flex flex-wrap gap-2">
              {actions.map((a) => (
                <button key={a.k} type="button" onClick={() => tx.start(a.k)} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-well px-4 text-[14px] tracking-[-0.01em] transition-colors hover:bg-ink hover:text-on-ink">
                  <Icon name={a.icon} size={16} />
                  {a.label}
                </button>
              ))}
              {isWallet && (
                <>
                  <Link href={`${ws.base}/swap`} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-well px-4 text-[14px] tracking-[-0.01em] transition-colors hover:bg-ink hover:text-on-ink">
                    <Icon name="swap" size={16} />
                    Swap
                  </Link>
                  <Link href={`${ws.base}/earn`} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-well px-4 text-[14px] tracking-[-0.01em] transition-colors hover:bg-ink hover:text-on-ink">
                    <Icon name="earn" size={16} />
                    Earn
                  </Link>
                </>
              )}
            </div>
          )}
          {!isWallet && !safe.isOwner && (
            <div className="mt-6"><Button size="sm" icon="receive" onClick={() => tx.start("fund")}>Add funds</Button></div>
          )}
        </Card>
        <Card className="overflow-hidden">
          {isWallet ? (
            <div className="p-5 sm:p-6">
              <SectionTitle>Pending incoming</SectionTitle>
              {!signer ? (
                <p className="text-[14px] leading-5 text-muted">Connect a wallet to see shielded funds and private payments waiting to be merged.</p>
              ) : !priv.unlocked ? (
                <p className="text-[14px] leading-5 text-muted">Unlock your private balance to see shielded funds and private payments waiting to be merged.</p>
              ) : pendingTokens.length > 0 ? (
                <>
                  <div className="space-y-1.5">
                    {pendingTokens.map((t) => (
                      <div key={t.contract} className="flex items-center gap-2.5">
                        <TokenLogo symbol={t.symbol} size={24} />
                        <Sealed id={isBorrowUsdc(t.contract) ? `pending:borrow-usdc:${t.contract}` : `pending:${t.symbol}`} value={fmtAmount(views![t.contract]!.pending)} unit={t.symbol} />
                      </div>
                    ))}
                  </div>
                  <p className="mt-2 text-[13px] leading-5 text-muted">Merge these funds to make them spendable.</p>
                  <Button variant="dark" size="sm" icon="merge" className="mt-4" onClick={() => tx.start("merge", pendingTokens[0]?.contract)}>Merge pending</Button>
                </>
              ) : (
                <p className="text-[14px] leading-5 text-muted">Nothing waiting. Shielded funds and private payments you receive show up here.</p>
              )}
              {acct.data && !acct.data.funded && (
                <div className="mt-5 border-t border-ink/[0.06] pt-4">
                  <p className="mb-3 text-[13px] text-muted">This account has no test XLM yet.</p>
                  <FundButton />
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between px-5 pt-5 sm:px-6">
                <h2 className="text-[18px] tracking-[-0.03em]">Waiting for signatures</h2>
                <Link href={`${ws.base}/transactions`} className="text-[13px] text-muted hover:text-ink">Queue</Link>
              </div>
              <div className="mt-2"><ProposalList address={subject} mode="queue" limit={3} /></div>
            </>
          )}
        </Card>
      </div>

      <PortfolioCard ws={ws} subject={subject} priv={priv} />

      <div className="mt-8">
        <SectionTitle
          actions={
            <RevealAllButton ws={ws} />
          }
        >
          Assets
        </SectionTitle>
        <AssetTable ws={ws} subject={subject} />
      </div>

      <div className="mt-8">
        <SectionTitle actions={<Link href={`${ws.base}/transactions`} className="text-[13px] text-muted hover:text-ink">See all</Link>}>Recent activity</SectionTitle>
        <ActivityList ws={ws} subject={subject} limit={5} />
      </div>
    </div>
  );
}

/* ───────────── Assets ───────────── */

function BalanceChips({ items, ws }: { items: { id: string; symbol: string; value: string | null; token?: string }[]; ws?: Workspace }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((it) => (
        <span key={it.id} className="inline-flex min-w-0 items-center gap-2 rounded-full bg-well py-1 pr-2 pl-1">
          <TokenLogo symbol={it.symbol} size={26} />
          {it.value === null ? (ws && it.token ? <span className="pr-0.5"><SetupButton ws={ws} token={it.token} /></span> : <span className="pr-1 text-[14px] text-muted">Not set up</span>) : <Sealed id={it.id} value={it.value} unit={it.symbol} />}
        </span>
      ))}
    </div>
  );
}

// Fixed column grid shared by every row: token | chart | USD value | Spendable | Pending | menu.
// Narrow: chart hidden; token + value on top, Spendable / Pending below. Wide (card ≥ 880px): one slim line.
function Row({ sym, name, badge, token, units, hidden, spendable, pending, spendLabel = "Spendable", menu }: { sym: string; name: string; badge?: string; token?: TokenInfo; units?: bigint | null; hidden?: boolean; spendable: ReactNode; pending?: ReactNode; spendLabel?: string; menu?: ReactNode }) {
  return (
  <div className="grid min-h-16 grid-cols-[minmax(0,1fr)_auto_32px] items-center gap-x-3 gap-y-2 border-t border-ink/[0.06] px-4 py-3 first:border-t-0 @min-[880px]:grid-cols-[minmax(0,1.2fr)_64px_136px_236px_176px_32px] @min-[880px]:gap-x-5 @min-[880px]:px-5">
    <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-3">
      <TokenLogo symbol={sym} size={36} />
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 truncate text-[15px]"><span>{sym}</span>{badge && <Badge tone="neutral">{badge}</Badge>}</div>
        <div className="truncate text-[12px] text-muted">{name}</div>
      </div>
    </div>
    <div className="hidden @min-[880px]:col-start-2 @min-[880px]:row-start-1 @min-[880px]:flex @min-[880px]:items-center @min-[880px]:justify-center">{token && <PriceChart token={token} />}</div>
    <div className="col-start-2 row-start-1 min-w-0 justify-self-end text-right @min-[880px]:col-start-3 @min-[880px]:w-full">{token && <PriceCell token={token} units={units ?? null} hidden={hidden} />}</div>
    <div className="col-span-2 col-start-1 row-start-2 flex min-w-0 flex-wrap items-start gap-x-6 gap-y-1 @min-[880px]:contents">
      <div className="min-w-0 @min-[880px]:col-start-4 @min-[880px]:row-start-1">
        <div className="text-[12px] text-muted">{spendLabel}</div>
        <div className="flex min-w-0 flex-wrap items-center gap-2">{spendable}</div>
      </div>
      {pending !== undefined && (
        <div className="min-w-0 @min-[880px]:col-start-5 @min-[880px]:row-start-1">
          <div className="text-[12px] text-muted">Pending</div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">{pending}</div>
        </div>
      )}
    </div>
    <div className="col-start-3 row-start-2 flex justify-end @min-[880px]:col-start-6 @min-[880px]:row-start-1">{menu}</div>
  </div>
);
}

function AssetTable({ ws, subject }: { ws: Workspace; subject: string }) {
  const { view, signer, revealed } = useSession();
  const acct = useAccountInfo(subject);
  const priv = usePrivate(ws);
  const views = priv.views;
  const tx = useNewTx();
  const dash = <span className="text-[15px] text-muted">—</span>;
  const muted = (text: string) => <span className="truncate text-[14px] text-muted">{text}</span>;
  if (view === "Public") {
    const bals = acct.data?.balances ?? [];
    // Hide the raw classic USDC / USDT trustlines that back cUSDC / cUSDT; those balances already show on the token rows.
    const tableTokens = ws.kind === "wallet" ? [...DEFAULT_TOKENS, ...BORROW_USDC_TOKENS] : DEFAULT_TOKENS;
    const others = bals.filter((b) => b.issuer && !tableTokens.some((t) => t.issuer === b.issuer && t.underlyingSymbol === b.code));
    return (
      <>
        {tx.modal}
        <Card className="@container overflow-hidden">
          {tableTokens.map((t) => {
            const u = t.underlyingSymbol;
            const isBorrow = isBorrowUsdc(t.contract);
            const b = isBorrow ? bals.find((x) => x.code === "USDC" && x.issuer === t.issuer) : bals.find((x) => x.code === u && !x.issuer);
            const id = isBorrow ? `a:borrow-usdc:${t.contract}` : u === "XLM" ? "a:xlm" : `a:${u}`;
            return (
              <Row key={t.contract} sym={u} badge={isBorrow ? (t.contract === BORROW_BLEND_USDC_TOKEN.contract ? "Blend Borrow" : "XOXNO Borrow") : undefined} name={`${tokenName(t)} · public`} token={t} units={acct.data ? BigInt(b?.amount ?? "0") : null} spendLabel="Balance"
                spendable={<Sealed id={id} value={acct.data ? fmtAmount(b?.amount ?? "0") : null} unit={u} />} menu={<AssetActions ws={ws} token={t.contract} start={tx.start} />} />
            );
          })}
          {others.map((b) => (
            <Row key={b.code + (b.issuer ?? "")} sym={b.code} name={`Issued by ${short(b.issuer ?? "")}`} spendLabel="Balance"
              spendable={<Sealed id={`a:${b.code}`} value={fmtAmount(b.amount)} unit={b.code} />} />
          ))}
        </Card>
      </>
    );
  }
  return (
    <>
      {tx.modal}
      <Card className="@container overflow-hidden">
        {(ws.kind === "wallet" ? [...DEFAULT_TOKENS, ...BORROW_USDC_TOKENS] : DEFAULT_TOKENS).map((t) => {
          const isBorrow = isBorrowUsdc(t.contract);
          const pv = views?.[t.contract];
          const registered = acct.data?.confidential.find((c) => c.token === t.contract)?.registered;
          const units = priv.unlocked && pv?.registered ? pv.spendable + pv.pending : null;
          const spendId = isBorrow ? `a:spend:borrow-usdc:${t.contract}` : t.symbol === "cXLM" ? "a:spend" : `a:spend:${t.symbol}`;
          const pendId = isBorrow ? `a:pend:borrow-usdc:${t.contract}` : t.symbol === "cXLM" ? "a:pend" : `a:pend:${t.symbol}`;
          const hidden = units !== null && !revealed.has(spendId) && !revealed.has(pendId);
          return (
            <Row key={t.contract} sym={t.symbol} badge={isBorrow ? (t.contract === BORROW_BLEND_USDC_TOKEN.contract ? "Blend Borrow" : "XOXNO Borrow") : undefined} name={`${t.name} · private`} token={t} units={units} hidden={hidden}
              {...(ws.kind === "wallet" && !signer
                ? { spendable: dash, pending: dash }
                : !priv.unlocked
                ? priv.mine || ws.kind !== "wallet"
                  ? { spendable: <UnlockCta ws={ws} compact />, pending: dash }
                  : { spendable: muted(registered ? "Encrypted" : "Not set up"), pending: dash }
                : ws.kind === "wallet" && priv.opened && !priv.opened(t.contract)
                  ? { spendable: <TokenUnlockButton token={t.contract} />, pending: dash }
                : !pv && priv.failed?.[t.contract]
                  ? { spendable: <ReadFailed retry={priv.retry} />, pending: dash }
                : !pv && registered !== false
                  ? { spendable: muted("Reading…"), pending: muted("Reading…") }
                  : !pv?.registered
                    ? { spendable: <SetupButton ws={ws} token={t.contract} />, pending: dash }
                    : {
                        spendable: <Sealed id={spendId} value={fmtAmount(pv.spendable)} unit={t.symbol} />,
                        pending: <Sealed id={pendId} value={fmtAmount(pv.pending)} unit={t.symbol} />,
                      })}
              menu={<AssetActions ws={ws} token={t.contract} start={tx.start} />} />
          );
        })}
        {ws.kind === "wallet" && signer && (
          <div className="border-t border-ink/[0.06] bg-well/40 px-4 py-4 sm:px-5">
            <div className="mb-3 text-[13px] text-muted">Testnet faucet: get public test tokens, then shield them.</div>
            <FaucetList compact />
          </div>
        )}
      </Card>
    </>
  );
}

function Assets({ ws, subject }: { ws: Workspace; subject: string }) {
  const { view, setView } = useSession();
  return (
    <div className="pt-8">
      <PageTitle actions={<RevealAllButton ws={ws} asButton />}>Assets</PageTitle>
      <p className="-mt-3 mb-5 text-[14px] text-muted">
        {view === "Private" ? "Private balances are encrypted on Stellar. Only the owners can read them here." : "Public balances anyone can see on Stellar."}{" "}
        <button type="button" className="cursor-pointer underline underline-offset-2 hover:text-ink" onClick={() => setView(view === "Private" ? "Public" : "Private")}>
          Show {view === "Private" ? "public" : "private"}
        </button>
      </p>
      <PortfolioCard ws={ws} subject={subject} priv={usePrivate(ws)} />
      <div className="mt-4" />
      <AssetTable ws={ws} subject={subject} />
    </div>
  );
}

/* ───────────── Transactions ───────────── */

function Transactions({ ws, subject }: { ws: Workspace; subject: string }) {
  const isSafe = ws.kind === "safe";
  const safe = useSafe(isSafe ? subject : null);
  const [tab, setTab] = useState<"Queue" | "History" | "Activity">(isSafe ? "Queue" : "Activity");
  return (
    <div className="pt-8">
      <PageTitle actions={isSafe ? <Segmented options={["Queue", "History", "Activity"] as const} value={tab} onChange={setTab} label="Transactions view" /> : undefined}>Transactions</PageTitle>
      {isSafe && tab !== "Activity" ? (
        <Card className="overflow-hidden"><ProposalList address={subject} mode={tab === "Queue" ? "queue" : "history"} /></Card>
      ) : (
        <ActivityList ws={ws} subject={subject} />
      )}
      <p className="mt-3 text-[12px] text-muted">
        {tab === "Activity" ? "Private transfer amounts are hidden on chain. Coffer decrypts the ones this account sent or received, on this device. Use the proof button to prove one amount to someone." : "Every transaction needs the Safe's threshold of co-signer approvals before anyone can execute it."}
      </p>
    </div>
  );
}

/* ───────────── Address book ───────────── */

function AddressBook() {
  const { contacts, saveContact, removeContact } = useSession();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [addr, setAddr] = useState("");
  const p = usePaged(contacts, 8);
  const ok = name.trim() && isG(addr);
  return (
    <div className="pt-8">
      <PageTitle actions={<Button size="sm" variant="dark" icon="plus" onClick={() => (setName(""), setAddr(""), setOpen(true))}>Add contact</Button>}>Address book</PageTitle>
      <Card className="overflow-hidden">
        {contacts.length === 0 ? (
          <div className="p-5"><Empty title="No contacts yet" text="Save people you pay often. They're kept in this browser only." /></div>
        ) : (
          p.rows.map((c) => (
            <div key={c.address} className="flex min-h-14 items-center gap-3 border-t border-ink/[0.06] px-4 py-2 first:border-t-0 sm:px-5">
              <PersonAvatar seed={c.address} size={32} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px]">{c.name}</div>
                <Addr value={c.address} n={5} className="text-[12px]" />
              </div>
              <button type="button" onClick={() => removeContact(c.address)} aria-label={`Remove ${c.name}`} className="grid h-8 w-8 cursor-pointer place-items-center rounded-full text-ink/45 hover:bg-well hover:text-[#c43d3d] dark:hover:text-[#fb7185]">
                <Icon name="trash" size={16} />
              </button>
            </div>
          ))
        )}
      </Card>
      {contacts.length > 8 && <div className="mt-3"><Pager {...p} label="contacts" /></div>}
      <Modal open={open} onOpenChange={setOpen} title="Add contact">
        <div className="space-y-4">
          <Field label="Name">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ama" className={inputCls} maxLength={40} />
          </Field>
          <Field label="Stellar address" hint={addr && !isG(addr) ? "Starts with G and is 56 characters." : undefined}>
            <input value={addr} onChange={(e) => setAddr(e.target.value.trim())} placeholder="G…" spellCheck={false} className={`${inputCls} font-mono text-[13px]`} />
          </Field>
          <Button variant="dark" className="w-full" disabled={!ok} onClick={() => (saveContact({ name: name.trim(), address: addr }), setOpen(false))}>
            Save contact
          </Button>
        </div>
      </Modal>
    </div>
  );
}

/* ───────────── Auditor & Proofs ───────────── */

function Auditor({ ws }: { ws: Workspace }) {
  const { signer } = useSession();
  const safe = useSafe(ws.kind === "safe" ? ws.address : null);
  const isSafe = ws.kind === "safe";
  const auditorId = isSafe ? (safe.record?.auditorId ?? null) : AUDITOR_ID;
  const subject = isSafe ? ws.address : (signer?.publicKey ?? null);
  const priv = usePrivate(ws);
  const { unlock } = useSession();
  return (
    <div className="pt-8">
      <PageTitle>Auditor & Proofs</PageTitle>

      <div className="mt-2">
        <SectionTitle>Share read-only viewing access</SectionTitle>
        {subject ? (
          <ShareViewingAccess ws={ws} subject={subject} />
        ) : (
          <Card className="p-5 sm:p-6">
            <p className="text-[14px] leading-6 text-ink/75">Give an auditor or teammate read-only access to view your live private balances and transaction history. Viewing keys can never spend or move funds.</p>
            <div className="mt-4"><ConnectButton size="md" variant="primary" /></div>
          </Card>
        )}
      </div>

      <div className="mt-8">
        <SectionTitle>Share a single payment proof</SectionTitle>
        <p className="-mt-2 mb-4 text-[14px] text-muted">Prove the exact amount of one private payment without exposing your balances or other transactions.</p>
        {subject ? (
          <SharePaymentProofs me={subject} accounts={priv.accounts} unlocked={priv.unlocked} onUnlock={isSafe ? undefined : () => void unlock()} />
        ) : (
          <SharePaymentProofs me="" accounts={{}} unlocked={false} />
        )}
      </div>

      <details className="group mt-8 rounded-2xl bg-surface ring-1 ring-inset ring-ink/[0.06]">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-[14px]">
          <span className="inline-flex items-center gap-2"><Icon name="auditor" size={16} className="text-ink/60" />Enter an auditor key manually</span>
          <Icon name="down" size={16} className="text-ink/50 transition-transform group-open:rotate-180" />
        </summary>
        <div className="border-t border-ink/[0.06] px-5 py-4">
          <p className="mb-4 text-[13px] leading-5 text-muted">For auditors who were given an auditor ID and key directly. It shows the private transfers and unshields bound to that auditor. The key stays on this device.</p>
          <AuditorConsole defaultId={auditorId ?? AUDITOR_ID} safeKey={isSafe && safe.session ? safe.session.auditorKeyHex() : null} />
        </div>
      </details>
    </div>
  );
}

/* ───────────── Settings ───────────── */

function SafeSettings({ ws }: { ws: Workspace }) {
  const address = ws.address!;
  const { signer, forgetSafe, lockSafe, nameOf } = useSession();
  const safe = useSafe(address);
  const [shown, setShown] = useState<string | null>(null);
  const rec = safe.record;
  return (
    <div className="pt-8">
      <PageTitle>Settings</PageTitle>
      <div className="grid max-w-[960px] gap-4 md:grid-cols-2">
        <Card className="p-5 sm:p-6">
          <SectionTitle>Safe</SectionTitle>
          <div className="flex items-center gap-3">
            <AccountAvatar seed={address} size={40} />
            <div className="min-w-0">
              <div className="truncate text-[15px]">{safe.name}</div>
              <Addr value={address} n={6} />
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-[14px]">
            <dt className="text-muted">Approvals needed</dt><dd>{safe.threshold} of {safe.owners.length}</dd>
            {rec?.createdTx && <><dt className="text-muted">Created</dt><dd className="min-w-0"><TxLink hash={rec.createdTx} label={new Date(rec.createdAt).toLocaleString()} /></dd></>}
          </dl>
        </Card>
        <Card className="p-5 sm:p-6">
          <SectionTitle>Auditor</SectionTitle>
          <div className="flex items-center gap-3">
            <AuditorAvatar seed={String(rec?.auditorId ?? "none")} size={40} />
            <div className="min-w-0">
              <div className="text-[15px]">{rec ? `Auditor ID ${rec.auditorId}` : "Not on record"}</div>
              {rec?.auditorTx && <TxLink hash={rec.auditorTx} label="Registered on Testnet" />}
            </div>
          </div>
          <p className="mt-3 text-[13px] leading-5 text-muted">The Safe&apos;s own auditor key is kept with the Safe&apos;s keys, so every co-signer with the invite link can audit the Safe.</p>
        </Card>
        <Card className="overflow-hidden md:col-span-2">
          <div className="px-5 pt-5 sm:px-6"><SectionTitle actions={<Signers owners={safe.owners} signed={[]} />}>Co-signers</SectionTitle></div>
          <CosignerManager address={address} />
          {safe.owners.map((o, i) => (
            <div key={o} className="flex min-h-14 items-center gap-3 border-t border-ink/[0.06] px-5 py-2 sm:px-6">
              <PersonAvatar seed={o} size={30} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px]">{nameOf(o) ?? `Co-signer ${i + 1}`} {o === signer?.publicKey && <Badge tone="blue">You</Badge>}</div>
                <Addr value={o} n={6} className="text-[12px]" />
              </div>
            </div>
          ))}
        </Card>
        <Card className="p-5 sm:p-6 md:col-span-2">
          <SectionTitle>Safe keys</SectionTitle>
          {!safe.session ? (
            <UnlockSafe address={address} />
          ) : (
            <>
              <InviteLinkCard address={address} />
              <div className="mt-4" />
              <div className="mt-4 flex flex-wrap gap-2">
                <Button size="sm" icon="key" onClick={() => setShown(safe.session!.auditorKeyHex())}>Show Safe auditor key</Button>
                <Button size="sm" icon="lock" onClick={() => (setShown(null), lockSafe(address))}>Forget key in this browser</Button>
              </div>
              {shown && (
                <div className="mt-4 flex min-w-0 items-center gap-1 rounded-xl bg-well p-3">
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{shown}</span>
                  <CopyButton value={shown} label="Copy key" />
                  <button type="button" onClick={() => setShown(null)} aria-label="Hide key" className="grid h-8 w-8 cursor-pointer place-items-center rounded-full text-ink/50 hover:bg-surface"><Icon name="eye-off" size={16} /></button>
                </div>
              )}
            </>
          )}
          <div className="mt-5 border-t border-ink/[0.06] pt-4">
            <Button variant="danger" size="sm" icon="trash" onClick={() => forgetSafe(address)}>Remove from this browser</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

function Settings({ subject }: { subject: string }) {
  const { signer, wallet, forgetTestKey, disconnect, lockPasskey } = useSession();
  const acct = useAccountInfo(subject);
  const [shown, setShown] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [pkConfirm, setPkConfirm] = useState(false);
  const conf = acct.data?.confidential[0];
  return (
    <div className="pt-8">
      <PageTitle>Settings</PageTitle>
      <div className="grid max-w-[860px] gap-4 md:grid-cols-2">
        <Card className="p-5 sm:p-6">
          <SectionTitle>Account</SectionTitle>
          <Addr value={subject} n={8} />
          <div className="mt-3 space-y-1 text-[14px] text-ink/70">
            <div>Signed in with: {signerLabel(signer?.kind)}</div>
            <div>Private balance: {conf?.registered ? "set up" : "not set up"}</div>
            <div>Auditor ID: {conf?.auditorId ?? AUDITOR_ID}</div>
          </div>
          {signer?.kind === "passkey" ? (
            <Button size="sm" icon="lock" className="mt-5" onClick={lockPasskey}>Lock wallet</Button>
          ) : (
            <Button size="sm" icon="logout" className="mt-5" onClick={disconnect}>Disconnect</Button>
          )}
        </Card>
        <Card className="p-5 sm:p-6">
          <SectionTitle>Back up your keys</SectionTitle>
          <StatusNote tone="warn">Anyone with these keys can read your private balance{signer?.kind === "burner" || signer?.kind === "passkey" ? " and spend it" : ""}. Never share them. Keep a copy somewhere safe.</StatusNote>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button size="sm" icon="key" disabled={!wallet} onClick={() => setShown(wallet!.exportKey())}>Show private-balance key</Button>
            {signer?.kind === "burner" && <Button size="sm" icon="key" onClick={() => setShown(burnerSecret())}>Show test account key</Button>}
            {signer?.kind === "passkey" && <Button size="sm" icon="key" onClick={() => setShown(passkeyRecoverySecret(signer))}>Back up recovery key</Button>}
          </div>
          {!wallet && <p className="mt-2 text-[12px] text-muted">Unlock your private balance first to back up its key.</p>}
          {shown && (
            <div className="mt-4 flex min-w-0 items-center gap-1 rounded-xl bg-well p-3">
              <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{shown}</span>
              <CopyButton value={shown} label="Copy key" />
              <button type="button" onClick={() => setShown(null)} aria-label="Hide key" className="grid h-8 w-8 cursor-pointer place-items-center rounded-full text-ink/50 hover:bg-surface"><Icon name="eye-off" size={16} /></button>
            </div>
          )}
        </Card>
        {signer?.kind === "passkey" && (
          <Card className="p-5 sm:p-6 md:col-span-2">
            <SectionTitle>Passkey wallet</SectionTitle>
            <p className="text-[14px] leading-5 text-ink/70">This wallet is saved securely on this device and unlocks with your passkey. Locking it removes the unlocked key from memory until you unlock it again.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" icon="lock" onClick={lockPasskey}>Lock wallet</Button>
              {pkConfirm ? (
                <>
                  <Button size="sm" variant="danger" icon="trash" onClick={() => (removePasskeyWallet(), lockPasskey(), setPkConfirm(false))}>Yes, remove it</Button>
                  <Button size="sm" onClick={() => setPkConfirm(false)}>Cancel</Button>
                </>
              ) : (
                <Button size="sm" variant="danger" icon="trash" onClick={() => setPkConfirm(true)}>Remove passkey wallet</Button>
              )}
            </div>
            {pkConfirm && <p className="mt-2 text-[12px] text-muted">Removing it deletes the wallet from this browser. You can only restore it with its recovery key.</p>}
          </Card>
        )}
        {signer?.kind === "burner" && (
          <Card className="p-5 sm:p-6 md:col-span-2">
            <SectionTitle>Test key</SectionTitle>
            <p className="text-[14px] leading-5 text-ink/70">This test key lives only in this browser. Forgetting it can&apos;t be undone, and its funds become unreachable unless you saved the key.</p>
            {confirm ? (
              <div className="mt-4 flex gap-2">
                <Button size="sm" variant="danger" icon="trash" onClick={() => (forgetTestKey(), setConfirm(false))}>Yes, forget it</Button>
                <Button size="sm" onClick={() => setConfirm(false)}>Cancel</Button>
              </div>
            ) : (
              <Button size="sm" variant="danger" icon="trash" className="mt-4" onClick={() => setConfirm(true)}>Forget test key</Button>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
