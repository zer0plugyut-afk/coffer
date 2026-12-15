"use client";

import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { AUDITOR_ID, fmtAmount, short, tokenByContract } from "@/lib/config";
import { TokenLogo } from "./token-ui";
import { auditorView, type AuditRow } from "@/lib/client/auditor";
import { checkProof, createRequest, createSelfRequest, parseProof, parseRequest, type CheckResult, type ProofFile } from "@/lib/client/disclosure";
import { friendlyError, type PrivateAccount } from "@/lib/client/engine";
import { useSession } from "@/lib/client/session";
import { Field, Modal, inputCls } from "../kite/extra";
import { Icon } from "../kite/icons";
import { Badge, Button, Card, Empty, Pager, SectionTitle, StatusNote, usePaged } from "../kite/ui";
import { Addr, TxLink, When } from "./bits";

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function CopyPill({ value, label, primary }: { value: string; label: string; primary?: boolean }) {
  const [done, setDone] = useState(false);
  return (
    <Button size={primary ? "md" : "sm"} variant={primary ? "primary" : "secondary"} icon={done ? "check" : "copy"} onClick={() => void navigator.clipboard.writeText(value).then(() => (setDone(true), setTimeout(() => setDone(false), 1500)))}>
      {done ? "Copied" : label}
    </Button>
  );
}

function FileButton({ onText, label }: { onText: (t: string) => void; label: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input ref={ref} type="file" accept="application/json,.json" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) onText(await f.text()); e.target.value = ""; }} />
      <Button size="sm" icon="deposit" onClick={() => ref.current?.click()}>{label}</Button>
    </>
  );
}

/** "Share proof": make a one-click link to a receipt that anyone can open and check, or answer someone's request code. */
export function ShareProofModal({ open, onOpenChange, account, txHash, ledger }: { open: boolean; onOpenChange: (o: boolean) => void; account: PrivateAccount; txHash: string; ledger: number }) {
  const [mode, setMode] = useState<"link" | "request">("link");
  const [req, setReq] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const reset = () => (setFile(null), setLink(null), setReq(""), setErr(null), setMode("link"));
  const tk = tokenByContract(account.client.cfg.contracts.token);
  const makeLink = async () => {
    setBusy(true);
    setErr(null);
    try {
      const ev = await account.findTransfer(txHash, ledger);
      const { request, receiptKey } = createSelfRequest();
      const { bundle, role } = await account.shareProof(ev, request);
      const out: ProofFile = { type: "coffer-proof", network: "testnet", token: tk.contract, role, request, bundle, receiptKey };
      const amount = await account.transferAmount(ev).catch(() => null);
      const r = await fetch("/api/proofs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ proof: out, amountDisplay: amount !== null ? `${fmtAmount(amount)} ${tk.symbol}` : undefined }) });
      const j = (await r.json()) as { path?: string; error?: string };
      if (!r.ok || !j.path) throw new Error(j.error ?? "Coffer couldn't save the proof. Try again.");
      setFile(JSON.stringify(out, null, 2));
      setLink(`${window.location.origin}${j.path}`);
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(false);
  };
  const makeForRequest = async () => {
    setBusy(true);
    setErr(null);
    try {
      const request = parseRequest(req);
      const ev = await account.findTransfer(txHash, ledger);
      const { bundle, role } = await account.shareProof(ev, request);
      const out: ProofFile = { type: "coffer-proof", network: "testnet", token: tk.contract, role, request, bundle };
      setFile(JSON.stringify(out, null, 2));
    } catch (e) {
      setErr(e instanceof SyntaxError ? "Paste the request code exactly as you got it." : friendlyError(e));
    }
    setBusy(false);
  };
  return (
    <Modal open={open} onOpenChange={(o) => (onOpenChange(o), o || reset())} title="Share proof">
      {link && file ? (
        <div className="space-y-4">
          <StatusNote tone="ok">Your link is ready. Anyone who opens it sees this one payment checked against Stellar Testnet.</StatusNote>
          <div className="flex min-w-0 items-center gap-2 rounded-2xl bg-well px-4 py-3">
            <Icon name="proof" size={17} className="shrink-0 text-ink/55" />
            <span className="min-w-0 flex-1 truncate font-mono text-[13px]" title={link}>{link}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <CopyPill value={link} label="Copy link" primary />
            <Button variant="dark" icon="external" href={link} external>Open receipt</Button>
          </div>
          <p className="text-[12px] leading-4 text-muted">Anyone with this link can see the amount of this one payment, and nothing else about your balance or other payments.</p>
          <button type="button" onClick={() => download(`coffer-proof-${txHash.slice(0, 8)}.json`, file)} className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] text-muted underline-offset-2 hover:text-ink hover:underline">
            <Icon name="receive" size={14} /> Download JSON for your records
          </button>
        </div>
      ) : file ? (
        <div className="space-y-4">
          <StatusNote tone="ok">Proof ready. Send this file back to whoever asked.</StatusNote>
          <pre className="max-h-48 overflow-auto rounded-xl bg-well p-3 font-mono text-[11px] leading-4 text-ink/70">{file.slice(0, 600)}…</pre>
          <div className="flex flex-wrap gap-2">
            <CopyPill value={file} label="Copy proof" />
            <Button size="sm" variant="dark" icon="receive" onClick={() => download(`coffer-proof-${txHash.slice(0, 8)}.json`, file)}>Download</Button>
          </div>
        </div>
      ) : mode === "link" ? (
        <div className="space-y-4">
          <p className="text-[14px] leading-5 text-ink/70">Make a link that proves the amount of this one private payment. Anyone you send it to can open it, with no wallet, and see it checked against Stellar Testnet.</p>
          <div className="flex items-center gap-3 rounded-2xl bg-well px-4 py-3">
            <TokenLogo symbol={tk.symbol} size={30} />
            <div className="min-w-0 text-[13px] leading-4 text-ink/70">The link shows the amount in {tk.symbol}, who sent it and who received it. It doesn&apos;t show your balance or any other payment.</div>
          </div>
          {err && <StatusNote tone="err">{err}</StatusNote>}
          <Button variant="dark" className="w-full" icon="proof" loading={busy} onClick={() => void makeLink()}>
            {busy ? "Making the proof…" : "Create link"}
          </Button>
          <button type="button" onClick={() => (setErr(null), setMode("request"))} className="block w-full cursor-pointer text-center text-[13px] text-muted underline-offset-2 hover:text-ink hover:underline">
            Someone sent me a request code instead
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-[14px] leading-5 text-ink/70">Answer a request code from someone who asked for a proof. Your proof only works for that request, and shows nothing else about your balance.</p>
          <Field label="Request code">
            <textarea value={req} onChange={(e) => setReq(e.target.value)} rows={4} spellCheck={false} placeholder='{"type":"coffer-proof-request",…}' className={`${inputCls} !h-auto py-3 font-mono text-[12px]`} />
          </Field>
          <div className="flex flex-wrap items-center gap-2">
            <FileButton onText={setReq} label="Upload request" />
          </div>
          {err && <StatusNote tone="err">{err}</StatusNote>}
          <Button variant="dark" className="w-full" icon="proof" loading={busy} disabled={!req.trim()} onClick={() => void makeForRequest()}>
            {busy ? "Making the proof…" : "Make proof"}
          </Button>
          <button type="button" onClick={() => (setErr(null), setMode("link"))} className="block w-full cursor-pointer text-center text-[13px] text-muted underline-offset-2 hover:text-ink hover:underline">
            Back to a shareable link
          </button>
        </div>
      )}
    </Modal>
  );
}

/** Ask for a proof, then check the file you get back against the transfer on Stellar Testnet. */
export function ProofChecker() {
  const [code, setCode] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<CheckResult | null>(null);
  const [proofToken, setProofToken] = useState<string>("");
  const [err, setErr] = useState<string | null>(null);
  const check = async () => {
    setBusy(true);
    setRes(null);
    setErr(null);
    try {
      const file = parseProof(text);
      setProofToken(file.token);
      setRes(await checkProof(file));
    } catch (e) {
      setErr(e instanceof SyntaxError ? "Paste the proof file exactly as you got it." : friendlyError(e));
    }
    setBusy(false);
  };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="p-5 sm:p-6">
        <div className="mb-1 flex items-center gap-2 text-[15px]"><span className="grid h-6 w-6 place-items-center rounded-full bg-ink text-[12px] text-on-ink">1</span>Ask for a proof</div>
        <p className="text-[13px] leading-5 text-muted">Make a one-time request and send it to the person who paid you, or who you paid. Each request works for one proof.</p>
        {code ? (
          <div className="mt-4 space-y-2">
            <pre className="max-h-32 overflow-auto rounded-xl bg-well p-3 font-mono text-[11px] leading-4 text-ink/70">{code}</pre>
            <div className="flex flex-wrap gap-2">
              <CopyPill value={code} label="Copy request" />
              <Button size="sm" icon="receive" onClick={() => download("coffer-proof-request.json", code)}>Download</Button>
              <Button size="sm" variant="ghost" icon="plus" onClick={() => setCode(JSON.stringify(createRequest(), null, 2))}>New request</Button>
            </div>
          </div>
        ) : (
          <Button variant="dark" size="sm" icon="plus" className="mt-4" onClick={() => setCode(JSON.stringify(createRequest(), null, 2))}>Create request</Button>
        )}
      </Card>
      <Card className="p-5 sm:p-6">
        <div className="mb-1 flex items-center gap-2 text-[15px]"><span className="grid h-6 w-6 place-items-center rounded-full bg-ink text-[12px] text-on-ink">2</span>Check the proof</div>
        <p className="text-[13px] leading-5 text-muted">Paste or upload the proof file. Coffer checks it against the transfer on Stellar Testnet.</p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} spellCheck={false} placeholder='{"type":"coffer-proof",…}' aria-label="Proof file" className={`${inputCls} mt-3 !h-auto py-3 font-mono text-[12px]`} />
        <div className="mt-3 flex flex-wrap gap-2">
          <FileButton onText={setText} label="Upload proof" />
          <Button size="sm" variant="dark" icon="seal" loading={busy} disabled={!text.trim()} onClick={() => void check()}>Check proof</Button>
        </div>
        {err && <StatusNote tone="err" className="mt-3">{err}</StatusNote>}
        {res && !res.ok && (
          <div className="mt-4 rounded-2xl bg-[#c43d3d]/[0.08] p-4">
            <div className="flex items-center gap-2 text-[15px] text-[#c43d3d] dark:text-[#fb7185]"><Icon name="x-circle" size={18} />Invalid</div>
            <p className="mt-1 text-[13px] text-ink/70">{res.message}</p>
          </div>
        )}
        {res && res.ok && (
          <div className="mt-4 rounded-2xl bg-[#0c9a53]/[0.08] p-4">
            <div className="flex items-center gap-2 text-[15px] text-[#0c9a53] dark:text-[#3df29a]"><Icon name="seal" size={18} />Verified</div>
            {res.reused && <p className="mt-1 text-[12px] text-muted">You already checked a proof for this request once.</p>}
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
              <dt className="text-muted">Amount</dt><dd className="tabular-nums">{fmtAmount(res.result.amount)} {tokenByContract(proofToken).underlyingSymbol}</dd>
              <dt className="text-muted">Proven by</dt><dd>the {res.result.role}</dd>
              <dt className="text-muted">From</dt><dd className="min-w-0"><Addr value={res.result.event.from} n={5} /></dd>
              <dt className="text-muted">To</dt><dd className="min-w-0"><Addr value={res.result.event.to} n={5} /></dd>
              <dt className="text-muted">Token</dt><dd className="inline-flex items-center gap-1.5"><TokenLogo symbol={tokenByContract(proofToken).symbol} size={18} />{tokenByContract(proofToken).symbol}</dd>
              <dt className="text-muted">Transaction</dt><dd className="min-w-0"><TxLink hash={res.result.event.txHash} /></dd>
            </dl>
          </div>
        )}
      </Card>
    </div>
  );
}

/** Decrypt everything bound to one auditor id, with that auditor's key. */
export function AuditorConsole({ defaultId, safeKey }: { defaultId: number; safeKey?: string | null }) {
  const { nameOf } = useSession();
  const [id, setId] = useState(String(defaultId));
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [data, setData] = useState<{ rows: AuditRow[]; accounts: number } | null>(null);
  const times = useQuery({ queryKey: ["activity-times"], enabled: !!data, queryFn: async () => (await (await fetch("/api/activity")).json()) as Record<string, string | null> });
  const paged = usePaged(data?.rows ?? [], 8);
  const run = async (k: string, i: number) => {
    setBusy(true);
    setErr(null);
    setData(null);
    try {
      setData(await auditorView(i, k));
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(false);
  };
  return (
    <Card className="p-5 sm:p-6">
      <div className="grid gap-3 sm:grid-cols-[120px_1fr_auto] sm:items-end">
        <Field label="Auditor ID">
          <input value={id} onChange={(e) => setId(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={inputCls} />
        </Field>
        <Field label="Auditor key">
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="64 hex characters" autoComplete="off" spellCheck={false} className={`${inputCls} font-mono text-[13px]`} />
        </Field>
        <Button variant="dark" icon="auditor" loading={busy} disabled={!key || !id} onClick={() => void run(key, Number(id))}>Decrypt</Button>
      </div>
      {safeKey && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-muted">
          You&apos;re a co-signer of this Safe.
          <Button size="sm" icon="lock-key" loading={busy} onClick={() => (setId(String(defaultId)), setKey(""), void run(safeKey, defaultId))}>Use this Safe&apos;s auditor key</Button>
        </div>
      )}
      {err && <StatusNote tone="err" className="mt-4">{err}</StatusNote>}
      {data && (
        <div className="mt-5">
          <div className="mb-2 text-[13px] text-muted">{data.accounts} account{data.accounts === 1 ? " uses" : "s use"} this auditor · {data.rows.length} record{data.rows.length === 1 ? "" : "s"} in the last 7 days</div>
          <div className="overflow-hidden rounded-2xl ring-1 ring-inset ring-ink/[0.06]">
            {data.rows.length === 0 ? (
              <div className="p-5"><Empty title="Nothing to show" text="No private transfers or unshields for this auditor in the last 7 days." /></div>
            ) : (
              paged.rows.map((r) => (
                <div key={r.id} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 border-t border-ink/[0.06] px-4 py-2 first:border-t-0">
                  <div className="min-w-0 flex-1 basis-[200px]">
                    <div className="text-[14px]">{r.type === "transfer" ? "Private transfer" : r.type === "withdraw" ? "Unshield" : "Shield"} <Badge>{r.side === "both" ? "both sides" : r.side}</Badge></div>
                    <div className="truncate text-[12px] text-muted">
                      <span className="font-mono">{nameOf(r.from) ?? short(r.from, 4)}</span> → <span className="font-mono">{nameOf(r.to) ?? short(r.to, 4)}</span> · <When iso={times.data?.[r.txHash] ?? null} />
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="flex items-center justify-end gap-1.5 text-[14px] tabular-nums"><TokenLogo symbol={tokenByContract(r.token).symbol} size={18} />{fmtAmount(r.amount)} {tokenByContract(r.token).symbol}</div>
                    {r.senderBalanceAfter !== null && <div className="text-[11px] text-muted">sender left with {fmtAmount(r.senderBalanceAfter)}</div>}
                  </div>
                  <TxLink hash={r.txHash} />
                </div>
              ))
            )}
          </div>
          <div className="mt-2"><Pager {...paged} label="records" /></div>
        </div>
      )}
    </Card>
  );
}

export const AUDITOR_TEXT = {
  wallet: `Personal wallets use Coffer's Testnet auditor (ID ${AUDITOR_ID}). It can read amounts for compliance but can't move funds.`,
  safe: (id: number) => `This Safe has its own auditor (ID ${id}). Its key is kept with the Safe's keys, so every co-signer with the invite link can read the Safe's transfers, and nobody else.`,
};
export { SectionTitle };
