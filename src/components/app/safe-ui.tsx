"use client";
import type { ReactNode } from "react";

import { useEffect, useState } from "react";
import { StrKey, xdr } from "@stellar/stellar-sdk";
import { isG } from "@/lib/config";
import { Field, Modal, inputCls } from "../kite/extra";
import { fmtAmount, short, tokenByContract } from "@/lib/config";
import { TokenLogo } from "./token-ui";
import { friendlyError, type Phase } from "@/lib/client/engine";
import { cachedSafeSecret, inviteLink, secretFromInput, approveProposal, executeProposal, rejectProposal, type Proposal, type ProposalKind, type Preview } from "@/lib/client/safe";
import { useLatestLedger, useProposals, useRefreshAll, useSafe, useSession } from "@/lib/client/session";
import { useQuery } from "@tanstack/react-query";
import { Icon, type IconName } from "../kite/icons";
import { Badge, Button, Card, Empty, Pager, StatusNote, usePaged } from "../kite/ui";
import { People, PersonAvatar, TxLink, When } from "./bits";

export const PROPOSAL_META: Record<ProposalKind, { title: string; icon: IconName }> = {
  register: { title: "Set up private balance", icon: "shield" },
  send: { title: "Send privately", icon: "lock" },
  shield: { title: "Shield", icon: "shield" },
  unshield: { title: "Unshield", icon: "unlock" },
  merge: { title: "Merge pending", icon: "merge" },
  "public-send": { title: "Send publicly", icon: "send" },
  owners: { title: "Change co-signers", icon: "users" },
};

/** Co-signers as a Winkfold AvatarGroup, with a check on everyone who approved. */
export function Signers({ owners, signed, rejected = [], size = 26 }: { owners: string[]; signed: string[]; rejected?: string[]; size?: number }) {
  const step = size - 8;
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size + step * (owners.length - 1), height: size }}>
      <People names={owners} size={size} />
      {owners.map((o, i) =>
        signed.includes(o) || rejected.includes(o) ? (
          <span
            key={o}
            title={`${short(o)} ${signed.includes(o) ? "approved" : "rejected"}`}
            className={`absolute grid h-[13px] w-[13px] place-items-center rounded-full text-white ring-2 ring-surface ${signed.includes(o) ? "bg-[#0c9a53]" : "bg-[#c43d3d]"}`}
            style={{ left: i * step + size - 11, top: size - 11 }}
          >
            <Icon name={signed.includes(o) ? "check" : "x"} size={8} />
          </span>
        ) : null,
      )}
    </span>
  );
}

export const INVITE_NOTE = "Share this link privately with your co-signers. Anyone with the link can view balances, but only registered co-signers can approve or execute transactions.";
export const NO_KEY_NOTE = "This browser doesn't have this Safe's viewing key yet — ask a co-signer for the Safe invite link.";

/**
 * Opens a Safe's shared keys in this browser: automatically from an invite link (#key=...) or the key cached here.
 * Only if neither works, shows a banner and a subtle fallback input for a pasted invite link or a legacy Safe password.
 */
export function UnlockSafe({ address, compact }: { address: string; compact?: boolean }) {
  const { unlockSafe } = useSession();
  const safe = useSafe(address);
  const [val, setVal] = useState("");
  const [showFallback, setShowFallback] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!safe.record) return <p className="text-[13px] text-muted">This Safe&apos;s keys aren&apos;t on record in Coffer.</p>;
  if (!safe.restoreChecked) return <p className="inline-flex items-center gap-2 text-[13px] text-muted"><Icon name="refresh" size={14} />Opening the Safe…</p>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await unlockSafe(safe.record!, secretFromInput(val));
      setVal("");
    } catch (x) {
      setErr(friendlyError(x));
    }
    setBusy(false);
  };
  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      {compact ? (
        <p className="inline-flex items-center gap-1.5 text-[13px] text-muted"><Icon name="lock" size={14} />Needs the Safe invite link</p>
      ) : (
        <div className="flex items-start gap-2.5 rounded-2xl bg-well px-4 py-3 text-[13px] leading-5 text-ink/75">
          <Icon name="key" size={16} />
          <span>{NO_KEY_NOTE}</span>
        </div>
      )}
      {compact ? null : showFallback ? (
        <form className="flex flex-wrap gap-2" onSubmit={submit}>
          <input value={val} onChange={(e) => setVal(e.target.value)} placeholder="Paste an invite link or older Safe password" aria-label="Invite link or older Safe password" autoComplete="off" spellCheck={false} className={`${inputCls} !h-10 min-w-0 flex-1`} />
          <Button type="submit" variant="dark" size="sm" icon="lock-key" loading={busy} disabled={!val.trim()}>
            Open Safe
          </Button>
          {err && <StatusNote tone="err" className="w-full">{err}</StatusNote>}
        </form>
      ) : (
        <button type="button" onClick={() => setShowFallback(true)} className="cursor-pointer text-[12px] text-muted underline-offset-2 hover:text-ink hover:underline">
          Have an invite link or an older Safe password? Enter it here
        </button>
      )}
    </div>
  );
}

/** One banner at the top of a Safe's pages when this browser has no key for it. */
export function SafeKeyBanner({ address }: { address: string }) {
  const safe = useSafe(address);
  if (!safe.record || safe.session || !safe.restoreChecked) return null;
  return (
    <div className="mt-6 rounded-3xl bg-surface p-4 ring-1 ring-ink/[0.06] sm:px-5">
      <UnlockSafe address={address} />
    </div>
  );
}

/** Copy the co-signer invite link. Only shown when this browser holds the Safe's key. */
export function InviteLinkCard({ address, bare }: { address: string; bare?: boolean }) {
  const [link, setLink] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const k = cachedSafeSecret(address);
    setLink(k ? inviteLink(address, k) : null);
  }, [address]);
  if (!link)
    return (
      <p className="text-[13px] leading-5 text-muted">
        This browser doesn&apos;t hold the Safe&apos;s invite key. It was opened with an older Safe password, or the key was cleared. Ask the creator for the invite link.
      </p>
    );
  return (
    <div>
      {!bare && <div className="mb-2 text-[15px] tracking-[-0.01em]">Co-signer invite link</div>}
      <div className="flex min-w-0 items-center gap-1 rounded-xl bg-well px-3 py-2">
        <Icon name="users" size={16} />
        <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{link.replace(/#key=.*/, "#key=…")}</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="primary" size="sm" icon={done ? "check" : "copy"} onClick={() => void navigator.clipboard.writeText(link).then(() => (setDone(true), setTimeout(() => setDone(false), 1500)))}>
          {done ? "Copied" : "Copy co-signer invite link"}
        </Button>
      </div>
      <p className="mt-2 text-[12px] leading-5 text-muted">{INVITE_NOTE}</p>
    </div>
  );
}

function usePreviews(address: string, list: Proposal[]) {
  const { session } = useSafe(address);
  return useQuery({
    queryKey: ["previews", address, !!session, list.map((p) => p.id).join(",")],
    enabled: !!session && list.length > 0,
    queryFn: async () => {
      const out: Record<string, Preview | null> = {};
      for (const p of list) out[p.id] = await session!.preview(p);
      return out;
    },
  });
}

/** The Safe's queue (pending) or history (executed / rejected), as slim rows with approve, reject and execute. */
export function ProposalList({ address, mode, limit }: { address: string; mode: "queue" | "history"; limit?: number }) {
  const props = useProposals(address);
  const ledger = useLatestLedger();
  const all = props.data ?? [];
  const list = all.filter((p) => {
    const expired = ledger.data ? p.expiresAtLedger < ledger.data : false;
    // Just-finished items stay in the queue for a couple of minutes so co-signers see the result.
    const justDone = p.status !== "pending" && Date.now() - Date.parse(p.updatedAt) < 120_000;
    return mode === "queue" ? (p.status === "pending" && !expired) || justDone : p.status !== "pending" || expired;
  });
  const shown = limit ? list.slice(0, limit) : list;
  const paged = usePaged(shown, 8);
  const previews = usePreviews(address, paged.rows);
  if (props.isLoading) return <p className="p-5 text-[14px] text-muted">Loading…</p>;
  if (shown.length === 0)
    return (
      <div className="p-5">
        <Empty title={mode === "queue" ? "Nothing waiting" : "No history yet"} text={mode === "queue" ? "New transactions from any co-signer wait here until enough co-signers approve." : "Executed and rejected transactions show up here."} />
      </div>
    );
  return (
    <>
      {paged.rows.map((p) => (
        <ProposalRow key={p.id} p={p} preview={previews.data?.[p.id]} latest={ledger.data ?? null} />
      ))}
      {!limit && <div className="px-4 pb-3"><Pager {...paged} label={mode === "queue" ? "waiting" : "transactions"} /></div>}
    </>
  );
}

function ProposalRow({ p, preview, latest }: { p: Proposal; preview: Preview | null | undefined; latest: number | null }) {
  const { signer, nameOf } = useSession();
  const safe = useSafe(p.safe);
  const refresh = useRefreshAll();
  const [busy, setBusy] = useState<null | "approve" | "reject" | "execute">(null);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hash, setHash] = useState<string | null>(null);
  const meta = PROPOSAL_META[p.kind] ?? PROPOSAL_META.send;
  const ownersChange = p.kind === "owners" ? ownersFromCall(p.call) : null;
  const signed = Object.keys(p.signatures);
  const rejected = Object.keys(p.rejections);
  const me = signer?.publicKey;
  const mine = !!me && safe.owners.includes(me);
  const ready = signed.length >= safe.threshold;
  const expired = latest !== null && p.expiresAtLedger < latest;
  const expiresAt = latest !== null ? new Date(Date.now() + (p.expiresAtLedger - latest) * 5_500).toISOString() : null;
  const tk = tokenByContract(p.token);
  const amount = preview?.amount ? `${fmtAmount(preview.amount)} ${p.kind === "public-send" || p.kind === "shield" ? tk.underlyingSymbol : tk.symbol}` : null;
  const go = async (kind: "approve" | "reject" | "execute") => {
    if (!signer) return;
    setBusy(kind);
    setErr(null);
    try {
      if (kind === "approve") await approveProposal(p, signer);
      else if (kind === "reject") await rejectProposal(p, signer);
      else setHash(await executeProposal(p, signer, setPhase));
      refresh();
    } catch (e) {
      const m = friendlyError(e);
      setErr(/InvalidProof|3506|proof/i.test(m) && kind === "execute" ? "The Safe's private balance changed after this was proposed, so its proof no longer fits. Reject it and propose again." : m);
    }
    setBusy(null);
    setPhase(null);
  };
  return (
    <div className="border-t border-ink/[0.06] px-4 py-3 first:border-t-0 sm:px-5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-[220px] items-center gap-3">
          {ownersChange ? (
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-well text-ink/70"><Icon name="users" size={17} /></span>
          ) : (
          <span className="relative grid h-9 w-9 shrink-0 place-items-center">
            <TokenLogo symbol={p.kind === "public-send" || p.kind === "shield" ? tk.underlyingSymbol : tk.symbol} size={36} />
            <span className="absolute -right-1 -bottom-1 grid h-[18px] w-[18px] place-items-center rounded-full bg-surface text-ink/70 ring-1 ring-ink/[0.08]"><Icon name={meta.icon} size={11} /></span>
          </span>
          )}
          <div className="min-w-0">
            <div className="truncate text-[14px] tracking-[-0.01em]">
              {meta.title}
              {ownersChange && <span className="text-ink/60"> · {ownersChange.threshold} of {ownersChange.owners.length}</span>}
              {amount && <span className="text-ink/60"> · {amount}</span>}
              {!amount && p.sealed && <span className="text-muted"> · <Icon name="lock" size={12} className="inline" /> hidden</span>}
            </div>
            <div className="truncate text-[12px] text-muted">
              {p.to ? <>to <span className="font-mono">{nameOf(p.to) ?? short(p.to, 5)}</span> · </> : null}
              by <span className="font-mono">{nameOf(p.proposer) ?? short(p.proposer, 4)}</span> · <When iso={p.createdAt} />
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <Signers owners={safe.owners} signed={signed} rejected={rejected} />
          <Badge tone={p.status === "executed" ? "green" : p.status === "rejected" || expired ? "red" : ready ? "blue" : "neutral"}>
            {p.status === "executed" ? "Executed" : p.status === "rejected" ? "Rejected" : expired ? "Expired" : `${signed.length}/${safe.threshold} signed`}
          </Badge>
        </div>
        {p.status === "pending" && !expired && mine && (
          <div className="flex flex-wrap gap-1.5">
            {!signed.includes(me!) && (
              <Button size="sm" variant="secondary" icon="check" loading={busy === "approve"} disabled={!!busy} onClick={() => void go("approve")}>
                Approve
              </Button>
            )}
            {!rejected.includes(me!) && (
              <Button size="sm" variant="ghost" icon="x" loading={busy === "reject"} disabled={!!busy} onClick={() => void go("reject")}>
                Reject
              </Button>
            )}
            {ready && (
              <Button size="sm" variant="primary" icon="send" loading={busy === "execute"} disabled={!!busy} onClick={() => void go("execute")}>
                Execute
              </Button>
            )}
          </div>
        )}
        {p.execHash && <TxLink hash={p.execHash} />}
      </div>
      {p.status === "pending" && !expired && expiresAt && <div className="mt-1 pl-12 text-[11px] text-muted">Approvals valid until about <When iso={expiresAt} /></div>}
      {phase && <div className="mt-2 pl-12 text-[12px] text-muted">{phase === "signing" ? "Approve the transaction in your wallet…" : phase === "submitting" ? "Sending to Stellar…" : ""}</div>}
      {hash && <StatusNote tone="ok" className="mt-2">Executed on Stellar. <TxLink hash={hash} /></StatusNote>}
      {err && <StatusNote tone="err" className="mt-2">{err}</StatusNote>}
    </div>
  );
}

/** Queue card for a Safe home. */
export function QueueCard({ address }: { address: string }) {
  return (
    <Card className="overflow-hidden">
      <ProposalList address={address} mode="queue" limit={4} />
    </Card>
  );
}

/** Read the co-signers and threshold an `update_owners` proposal would set, from its stored call. */
export function ownersFromCall(call: { func: string }): { owners: string[]; threshold: number } | null {
  try {
    const inv = xdr.HostFunction.fromXDR(call.func, "base64").invokeContract();
    if (inv.functionName().toString() !== "update_owners") return null;
    const [o, t] = inv.args();
    if (!o || !t) return null;
    return { owners: (o.vec() ?? []).map((v) => StrKey.encodeEd25519PublicKey(v.bytes())), threshold: t.u32() };
  } catch {
    return null;
  }
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Change a Safe's co-signers and approvals needed after creation. The change is a proposal (kind "owners") that the
 * current co-signers approve under the current threshold; once executed, the Safe's update_owners takes effect.
 */
export function CosignerManager({ address }: { address: string }) {
  const { signer, nameOf } = useSession();
  const safe = useSafe(address);
  const refresh = useRefreshAll();
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<string[]>([]);
  const [threshold, setThreshold] = useState(1);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const me = signer?.publicKey;
  const begin = () => {
    setList([...safe.owners]);
    setThreshold(safe.threshold || 1);
    setErr(null);
    setDone(false);
    setOpen(true);
  };
  const clean = list.map((s) => s.trim());
  const filled = clean.filter(Boolean);
  const dupes = new Set(filled).size !== filled.length;
  const badAddr = filled.some((a) => !isG(a));
  const changed = !sameSet(filled, safe.owners) || threshold !== safe.threshold;
  const problem =
    filled.length === 0 ? "Keep at least one co-signer." :
    filled.length > 10 ? "A Safe can have at most 10 co-signers." :
    badAddr ? "Each co-signer must be a Stellar address that starts with G (56 characters)." :
    dupes ? "A co-signer is listed twice." :
    threshold < 1 || threshold > filled.length ? "Approvals needed must be between 1 and the number of co-signers." :
    !changed ? "Nothing has changed yet." : null;
  const added = filled.filter((a) => !safe.owners.includes(a));
  const removed = safe.owners.filter((a) => !filled.includes(a));
  const submit = async () => {
    if (!safe.session || !signer || problem) return;
    setBusy(true);
    setErr(null);
    try {
      await safe.session.proposeOwners(filled, threshold, signer);
      setDone(true);
      refresh();
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(false);
  };
  return (
    <div className="border-t border-ink/[0.06] px-5 py-4 sm:px-6">
      <Modalish open={open} onOpenChange={setOpen}>
        {done ? (
          <div className="space-y-3">
            <StatusNote tone="ok">Proposed and signed by you. It takes effect once {safe.threshold} of the current co-signers approve and someone executes it from the queue.</StatusNote>
            <Button variant="dark" className="w-full" onClick={() => setOpen(false)}>Done</Button>
          </div>
        ) : !safe.session ? (
          <UnlockSafe address={address} />
        ) : (
          <div className="space-y-4">
            <p className="text-[13px] leading-5 text-muted">Add or remove co-signers and choose how many approvals are needed. The change is proposed to the queue, and the current co-signers approve it under the current rule ({safe.threshold} of {safe.owners.length}).</p>
            <div className="space-y-2">
              {list.map((v, i) => (
                <div key={i} className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0">{isG(v.trim()) ? <PersonAvatar seed={v.trim()} size={28} /> : <span className="grid h-7 w-7 place-items-center rounded-full bg-well text-[12px] text-muted">{i + 1}</span>}</span>
                  <input value={v} onChange={(e) => setList((l) => l.map((x, j) => (j === i ? e.target.value.trim() : x)))} placeholder="G…" aria-label={`Co-signer ${i + 1}`} spellCheck={false} className={`${inputCls} !h-10 min-w-0 flex-1 font-mono text-[12px]`} />
                  {safe.owners.includes(v.trim()) ? null : <Badge tone="blue">New</Badge>}
                  <button type="button" onClick={() => setList((l) => l.filter((_, j) => j !== i))} disabled={list.length <= 1} aria-label={`Remove co-signer ${i + 1}`} title="Remove" className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-ink/45 hover:bg-well hover:text-[#c43d3d] disabled:cursor-not-allowed disabled:opacity-30 dark:hover:text-[#fb7185]">
                    <Icon name="trash" size={16} />
                  </button>
                </div>
              ))}
            </div>
            <Button size="sm" icon="plus" disabled={list.length >= 10} onClick={() => setList((l) => [...l, ""])}>Add co-signer</Button>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-well px-4 py-3">
              <div className="min-w-0">
                <div className="text-[14px]">Approvals needed</div>
                <div className="text-[12px] text-muted">{threshold} of {filled.length} co-signers</div>
              </div>
              <div className="flex items-center gap-1.5">
                <button type="button" aria-label="Fewer approvals" onClick={() => setThreshold((t) => Math.max(1, t - 1))} className="grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-surface text-[16px] ring-1 ring-inset ring-ink/[0.08] hover:bg-ink hover:text-on-ink">−</button>
                <span className="w-6 text-center text-[15px] tabular-nums">{threshold}</span>
                <button type="button" aria-label="More approvals" onClick={() => setThreshold((t) => Math.min(Math.max(1, filled.length), t + 1))} className="grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-surface ring-1 ring-inset ring-ink/[0.08] hover:bg-ink hover:text-on-ink"><Icon name="plus" size={14} /></button>
              </div>
            </div>
            {(added.length > 0 || removed.length > 0) && (
              <div className="text-[12px] leading-5 text-muted">
                {added.length > 0 && <div className="truncate">Adding: {added.map((a) => nameOf(a) ?? short(a, 4)).join(", ")}</div>}
                {removed.length > 0 && <div className="truncate">Removing: {removed.map((a) => nameOf(a) ?? short(a, 4)).join(", ")}</div>}
              </div>
            )}
            {added.length > 0 && (
              <div className="rounded-2xl bg-well p-3">
                <p className="mb-2 text-[13px] leading-5 text-ink/75">New co-signers use the same Safe key, so send them the existing co-signer invite link. Without it they can approve, but can&apos;t read the Safe&apos;s private balances.</p>
                <InviteLinkCard address={address} bare />
              </div>
            )}
            {me && removed.includes(me) && <StatusNote tone="warn">You are removing yourself. After this change you can no longer approve for this Safe.</StatusNote>}
            {problem && problem !== "Nothing has changed yet." ? <StatusNote tone="warn">{problem}</StatusNote> : null}
            {err && <StatusNote tone="err">{err}</StatusNote>}
            <Button variant="dark" className="w-full" icon="users" loading={busy} disabled={!!problem} onClick={() => void submit()}>Propose change</Button>
          </div>
        )}
      </Modalish>
      {safe.isOwner ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 text-[13px] leading-5 text-muted">Add or remove co-signers, or change how many approvals are needed. Current co-signers approve the change.</p>
          <Button size="sm" icon="users" onClick={begin}>Change co-signers</Button>
        </div>
      ) : (
        <p className="text-[13px] text-muted">Only co-signers can change the co-signers or the approvals needed.</p>
      )}
    </div>
  );
}

function Modalish({ open, onOpenChange, children }: { open: boolean; onOpenChange: (o: boolean) => void; children: ReactNode }) {
  return <Modal open={open} onOpenChange={onOpenChange} title="Change co-signers">{children}</Modal>;
}
