"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { fmtAmount, short, tokenByContract } from "@/lib/config";
import { friendlyError, type PrivateAccount } from "@/lib/client/engine";
import { safeViewingKeys, viewingLink, walletViewingKeys } from "@/lib/client/viewing";
import { useAccountInfo, useSafe, useSession, type IndexedEvent } from "@/lib/client/session";
import { inputCls } from "../kite/extra";
import { Icon } from "../kite/icons";
import { Button, Card, Empty, Pager, StatusNote, usePaged } from "../kite/ui";
import { TxLink, When } from "./bits";
import { ShareProofModal } from "./proofs";
import { UnlockSafe } from "./safe-ui";
import { TokenLogo } from "./token-ui";
import type { Workspace } from "./shell";

/** Section A: copy a read-only viewing link for this personal wallet or Safe. */
export function ShareViewingAccess({ ws, subject }: { ws: Workspace; subject: string }) {
  const { signer, wallets, unlockToken, unlocking } = useSession();
  const safe = useSafe(ws.kind === "safe" ? subject : null);
  const isSafe = ws.kind === "safe";
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const make = async () => {
    setErr(null);
    setBusy(true);
    try {
      const payload = isSafe ? safeViewingKeys(safe.session!) : await walletViewingKeys(wallets, unlockToken);
      const l = viewingLink(subject, payload);
      setLink(l);
      try {
        await navigator.clipboard.writeText(l);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch {}
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(false);
  };

  return (
    <Card className="p-5 sm:p-6">
      <p className="text-[14px] leading-6 text-ink/75">Give an auditor or teammate read-only access to view your live private balances and transaction history. Viewing keys can never spend or move funds.</p>
      <div className="mt-4">
        {isSafe ? (
          safe.session ? (
            <Button variant="primary" icon="eye" loading={busy} onClick={() => void make()}>Copy Safe auditor link</Button>
          ) : (
            <div className="space-y-3">
              <StatusNote tone="warn">Open this Safe with its co-signer invite link first, then you can copy its read-only auditor link.</StatusNote>
              <UnlockSafe address={subject} compact />
            </div>
          )
        ) : !signer ? (
          <StatusNote tone="warn">Connect your wallet to copy a read-only viewing link for your personal wallet.</StatusNote>
        ) : (
          <Button variant="primary" icon={copied ? "check" : "eye"} loading={busy || unlocking} onClick={() => void make()}>
            {copied ? "Link copied" : Object.keys(wallets).length ? "Copy read-only viewing link" : "Unlock and copy read-only viewing link"}
          </Button>
        )}
      </div>
      {err && <StatusNote tone="err" className="mt-3">{err}</StatusNote>}
      {link && (
        <div className="mt-4 space-y-2">
          <div className="flex min-w-0 items-center gap-2 rounded-2xl bg-well px-4 py-3">
            <Icon name="eye" size={17} className="shrink-0 text-ink/55" />
            <span className="min-w-0 flex-1 truncate font-mono text-[13px]" title={link}>{link}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" icon={copied ? "check" : "copy"} onClick={() => void navigator.clipboard.writeText(link).then(() => (setCopied(true), setTimeout(() => setCopied(false), 2000)))}>{copied ? "Copied" : "Copy link"}</Button>
            <Button size="sm" variant="dark" icon="external" href={link} external>Open preview</Button>
            <span className="text-[13px] text-[#0c9a53] dark:text-[#3df29a]">Read-only link ready. Send it to your auditor.</span>
          </div>
        </div>
      )}
      <p className="mt-3 flex items-start gap-1.5 text-[12px] leading-4 text-muted"><Icon name="lock" size={13} className="mt-0.5 shrink-0" />The viewing key stays in the # part of the link and never touches Coffer&apos;s server.</p>
    </Card>
  );
}

function ProofRow({ e, me, account }: { e: IndexedEvent; me: string; account: PrivateAccount | null }) {
  const [open, setOpen] = useState(false);
  const tk = tokenByContract(e.contract);
  const isTransfer = e.type === "transfer" || e.type === "spender_transfer";
  const outgoing = isTransfer ? e.from === me : e.type === "withdraw";
  const other = isTransfer ? (outgoing ? e.to : e.from) : e.type === "withdraw" ? e.to : null;
  const label = isTransfer ? (outgoing ? "Sent privately" : "Received privately") : "Unshielded";
  return (
    <div className="flex min-h-14 items-center gap-3 border-t border-ink/[0.06] px-4 py-2 first:border-t-0 sm:px-5">
      <TokenLogo symbol={isTransfer ? tk.symbol : tk.underlyingSymbol} size={32} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px]">{label} · {tk.symbol}</div>
        <div className="truncate text-[12px] text-muted">
          {other ? <>{outgoing ? "to " : "from "}<span className="font-mono">{short(other, 5)}</span> · </> : null}
          <When iso={e.closedAt} />
        </div>
      </div>
      {e.amount && <div className="hidden text-[13px] tabular-nums text-muted sm:block">{fmtAmount(e.amount)} {tk.underlyingSymbol}</div>}
      {isTransfer && account ? (
        <>
          <Button size="sm" icon="proof" onClick={() => setOpen(true)}>Share proof</Button>
          <ShareProofModal open={open} onOpenChange={setOpen} account={account} txHash={e.txHash} ledger={e.ledger} />
        </>
      ) : isTransfer ? (
        <span className="text-[12px] text-muted">Unlock to share</span>
      ) : null}
      <TxLink hash={e.txHash} />
    </div>
  );
}

/** Section B: list private payments with one-click proof links, plus a bar to open a proof link. */
export function SharePaymentProofs({ me, accounts, unlocked, onUnlock }: { me: string; accounts: Record<string, PrivateAccount>; unlocked: boolean; onUnlock?: () => void }) {
  const acct = useAccountInfo(me);
  const router = useRouter();
  const [q, setQ] = useState("");
  const [bad, setBad] = useState(false);
  const rows = (acct.data?.events ?? []).filter((e) => e.type === "transfer" || e.type === "spender_transfer" || e.type === "withdraw");
  const paged = usePaged(rows, 8);
  const open = () => {
    const v = q.trim();
    const m = v.match(/\/proof\/([A-Za-z0-9_-]+)/) ?? v.match(/^([A-Za-z0-9_-]{6,64})$/);
    if (!m) return setBad(true);
    setBad(false);
    router.push(`/proof/${m[1]}`);
  };
  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        {acct.isLoading ? (
          <p className="p-5 text-[14px] text-muted">Loading private payments…</p>
        ) : rows.length === 0 ? (
          <div className="p-5"><Empty title="No private payments yet" text="Shield and send a private payment to create a verifiable receipt link." /></div>
        ) : (
          <>
            {!unlocked && onUnlock && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/[0.06] px-4 py-3 text-[13px] text-muted sm:px-5">
                Unlock your private balances to make proof links.
                <Button size="sm" variant="dark" icon="unlock" onClick={onUnlock}>Unlock</Button>
              </div>
            )}
            {paged.rows.map((e) => <ProofRow key={e.id} e={e} me={me} account={accounts[e.contract] ?? null} />)}
          </>
        )}
      </Card>
      {rows.length > 8 && <Pager {...paged} label="payments" />}
      <Card className="p-4 sm:p-5">
        <div className="mb-2 text-[14px]">Verify a proof link</div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && open()} placeholder="Paste a /proof/… link or proof ID" aria-label="Proof link" className={`${inputCls} min-w-0 flex-1`} />
          <Button variant="dark" icon="seal" disabled={!q.trim()} onClick={open}>Open &amp; verify</Button>
        </div>
        {bad && <StatusNote tone="err" className="mt-2">That doesn&apos;t look like a proof link. Paste the full /proof/… link.</StatusNote>}
      </Card>
    </div>
  );
}
