"use client";
import { addTrustline } from "@/lib/client/earn";

import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import { BORROW_USDC_TOKENS, isBorrowUsdc, publicBalanceFor, DEFAULT_TOKENS, fmtAmount, isC, isG, parseAmount, tokenByContract, type TokenInfo } from "@/lib/config";
import { TokenLogo, TokenPicker } from "./token-ui";
import { friendlyError, sendPublicXlm, type Phase } from "@/lib/client/engine";
import type { CofferWallet } from "@/lib/client/engine";
import { useAccountInfo, usePrivateView, usePrivateViews, useProposals, useRefreshAll, useSafe, useSafePrivateView, useSession } from "@/lib/client/session";
import { fundSafePublic, shieldIntoSafe, type SafeSession } from "@/lib/client/safe";
import type { Action } from "@/lib/client/engine";
import { UnlockSafe } from "./safe-ui";
import { AmountWell, Field, LiveSteps, Modal, inputCls, type LiveState } from "../kite/extra";
import { Icon, type IconName } from "../kite/icons";
import { Button, StatusNote } from "../kite/ui";
import { CopyButton, PersonAvatar, TxLink } from "./bits";
import { ConnectButton } from "./connect";
import { useWorkspace } from "./shell";


/** Wallet token pickers include the Borrow cUSDC tokens (Circle Testnet USDC and Blend Testnet USDC), deduped by contract. Safes keep the default list. */
export const WALLET_TX_TOKENS: TokenInfo[] = [...DEFAULT_TOKENS, ...BORROW_USDC_TOKENS].filter(
  (t, i, all) => all.findIndex((x) => x.contract === t.contract) === i,
);

export type TxKind = "send" | "shield" | "unshield" | "merge" | "public-send" | "fund";

const META: Record<TxKind, { title: string; text: string; icon: IconName; priv: boolean }> = {
  send: { title: "Send privately", text: "The amount stays hidden on Stellar", icon: "lock", priv: true },
  shield: { title: "Shield", text: "Public tokens into your private balance", icon: "shield", priv: true },
  unshield: { title: "Unshield", text: "Private balance back to public tokens", icon: "unlock", priv: true },
  merge: { title: "Merge pending", text: "Move incoming private funds into what you can spend", icon: "merge", priv: true },
  "public-send": { title: "Send publicly", text: "A normal Stellar payment anyone can see", icon: "send", priv: false },
  fund: { title: "Add funds", text: "Test tokens from the faucet, or receive by QR", icon: "receive", priv: false },
};

export function NewTxButton({ compact }: { compact?: boolean }) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<TxKind | null>(null);
  const safeInfo = useSafe(ws?.kind === "safe" ? ws.address : null);
  const viewer = ws?.kind === "safe" && !safeInfo.isOwner && !safeInfo.isLoading;
  return (
    <>
      <Button variant="primary" icon="plus" className={compact ? "w-full !h-10" : "w-full"} onClick={() => (setKind(null), setOpen(true))}>
        New transaction
      </Button>
      {viewer && !compact && <p className="mt-2 px-2 text-[12px] leading-4 text-muted">Connect as a co-signer to propose. Anyone can add funds.</p>}
      <TxModal open={open} onOpenChange={setOpen} kind={kind} setKind={setKind} />
    </>
  );
}

export function TxModal({ open, onOpenChange, kind, setKind, initialToken }: { open: boolean; onOpenChange: (o: boolean) => void; kind: TxKind | null; setKind: (k: TxKind | null) => void; initialToken?: string | null }) {
  const ws = useWorkspace();
  const walletViews = usePrivateViews();
  const choices = ws?.kind === "safe" ? DEFAULT_TOKENS : WALLET_TX_TOKENS;
  const [token, setToken] = useState(DEFAULT_TOKENS[0]!.contract);
  const picked = useRef(false);
  const choose = (t: string) => {
    picked.current = true;
    setToken(t);
  };
  useEffect(() => {
    if (!open) {
      picked.current = false;
      return;
    }
    picked.current = false;
    if (initialToken && choices.some((t) => t.contract === initialToken)) {
      picked.current = true;
      setToken(initialToken);
      return;
    }
    setToken(DEFAULT_TOKENS[0]!.contract);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialToken, kind]);
  // Opening Merge pending without a token starts on the first token that actually has funds waiting, Circle Testnet cUSDC included.
  useEffect(() => {
    if (!open || picked.current || initialToken || kind !== "merge" || ws?.kind === "safe") return;
    const pending = WALLET_TX_TOKENS.find((t) => (walletViews.data?.[t.contract]?.pending ?? 0n) > 0n);
    if (pending) setToken(pending.contract);
  }, [open, initialToken, kind, walletViews.data, ws?.kind]);
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={kind ? META[kind].title : "New transaction"}>
      {kind ? (
        <>
          <button type="button" onClick={() => setKind(null)} className="-mt-1 mb-4 inline-flex cursor-pointer items-center gap-1 text-[13px] text-muted hover:text-ink">
            <Icon name="arrow-left" size={13} /> All actions
          </button>
          <Flow kind={kind} close={() => onOpenChange(false)} token={token} setToken={choose} />
        </>
      ) : (
        <Picker onPick={setKind} />
      )}
    </Modal>
  );
}

function Picker({ onPick }: { onPick: (k: TxKind) => void }) {
  const Tile = ({ k, wide }: { k: TxKind; wide?: boolean }) => {
    const x = META[k];
    return (
      <button
        type="button"
        onClick={() => onPick(k)}
        className={`group relative flex cursor-pointer rounded-2xl bg-well text-left ring-1 ring-inset ring-transparent transition-[background-color,box-shadow,transform] duration-200 hover:-translate-y-px hover:bg-surface hover:shadow-[0_10px_24px_-14px_rgba(10,20,40,0.35)] hover:ring-ink/[0.07] ${wide ? "col-span-2 items-center gap-4 p-4" : "flex-col gap-5 p-4"}`}
      >
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${x.priv ? "bg-ink text-on-ink" : "bg-surface text-ink ring-1 ring-inset ring-ink/[0.07]"}`}>
          <Icon name={x.icon} size={18} />
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block text-[15px] tracking-[-0.02em]">{x.title}</span>
          <span className="mt-0.5 block text-[12px] leading-4 text-muted">{x.text}</span>
        </span>
        {wide && <Icon name="arrow-right" size={16} className="text-ink/30 transition-transform group-hover:translate-x-0.5" />}
      </button>
    );
  };
  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-2 flex items-center gap-1.5 text-[13px] text-muted">
          <Icon name="lock" size={13} /> Private, amounts stay encrypted
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <Tile k="send" wide />
          <Tile k="shield" />
          <Tile k="unshield" />
          <Tile k="merge" wide />
        </div>
      </section>
      <section>
        <h3 className="mb-2 flex items-center gap-1.5 text-[13px] text-muted">
          <Icon name="eye" size={13} /> Public, visible on chain
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <Tile k="public-send" />
          <Tile k="fund" />
        </div>
      </section>
    </div>
  );
}

/* ───────────── Flows ───────────── */

type Run = { phase: Phase | "idle" | "error"; hash?: string; error?: string; label?: string };

function stepsFor(proof: boolean, phase: Run["phase"], failed: boolean, hash?: string) {
  const order: Phase[] = proof ? ["proving", "signing", "submitting", "done"] : ["signing", "submitting", "done"];
  const labels: Record<string, string> = { proving: "Make the proof in your browser", signing: "Approve in your wallet", submitting: "Send to Stellar" };
  const at = phase === "idle" ? -1 : phase === "error" ? -2 : order.indexOf(phase as Phase);
  return order
    .filter((p) => p !== "done")
    .map((p, i) => {
      let state: LiveState = "wait";
      if (at === -2) state = failed ? "fail" : "wait";
      else if (at > i || phase === "done") state = "done";
      else if (at === i) state = "now";
      return { label: labels[p]!, state, detail: p === "submitting" && hash ? <TxLink hash={hash} /> : undefined };
    });
}

/** Gates every flow: connected → funded → (private) unlocked → set up. */
type TokenPick = { token: string; setToken: (t: string) => void };

type PublicBalances = { code: string; issuer: string | null; amount: string }[];

function TokenField({ token, setToken, side = "confidential", tokens, balances }: TokenPick & { side?: "confidential" | "public"; tokens?: TokenInfo[]; balances?: PublicBalances }) {
  return (
    <Field label="Token">
      <TokenPicker value={token} onChange={setToken} side={side} tokens={tokens} balances={balances} />
    </Field>
  );
}

function Flow({ kind, close, token, setToken }: { kind: TxKind; close: () => void } & TokenPick) {
  const ws = useWorkspace();
  if (ws?.kind === "safe" && ws.address) return <SafeFlow kind={kind} close={close} address={ws.address} token={token} setToken={setToken} />;
  return <WalletFlow kind={kind} close={close} token={token} setToken={setToken} />;
}

function WalletFlow({ kind, close, token, setToken }: { kind: TxKind; close: () => void } & TokenPick) {
  const { signer, wallets, unlockToken, unlocking, unlockError } = useSession();
  const wallet = wallets[token] ?? null;
  const acct = useAccountInfo(signer?.publicKey);
  const pv = usePrivateView(token);
  const t = tokenByContract(token);
  const priv = META[kind].priv;
  const pick = kind === "public-send" || kind === "shield" ? "public" : "confidential";
  if (kind === "fund") return <FundFlow />;
  if (!signer) return <Gate text="Connect a wallet to continue." action={<ConnectButton />} />;
  if (acct.isLoading) return <p className="text-[14px] text-muted">Checking your account…</p>;
  if (acct.data && !acct.data.funded) return <Gate text="This account has no test XLM yet. Add some first." action={<FundButton />} />;
  const picker = <div className="mb-4"><TokenField token={token} setToken={setToken} side={pick} tokens={WALLET_TX_TOKENS} balances={kind === "shield" ? acct.data?.balances : undefined} /></div>;
  if (kind === "shield") {
    const reg = acct.data?.confidential.find((c) => c.token === token)?.registered;
    if (reg === undefined) return <div>{picker}<p className="text-[14px] text-muted">Checking your private {t.symbol} balance…</p></div>;
    // Not set up on chain yet: one setup screen, even if the private key isn't opened in this browser.
    if (!reg) return <div>{picker}<ShieldSetup token={token} /></div>;
    // Shielding is a public deposit, so an already set-up balance can be shielded without unlocking.
    return <>{picker}<ShieldFlow key={token} close={close} token={token} /></>;
  }
  if (priv && !wallet)
    return (
      <div>
        {picker}
        <Gate
          text={signer.kind === "varial" ? `Unlock your private ${t.symbol} balance. Varial Wallet will ask you to sign a short message twice. Nothing is sent.` : "Opening your private balance…"}
          action={
            <Button variant="dark" icon="lock-key" loading={unlocking} onClick={() => void unlockToken(token)}>
              Unlock private balance
            </Button>
          }
          error={unlockError}
        />
      </div>
    );
  if (priv && pv.data && !pv.data.registered) return <div>{picker}<SetupFlow token={token} /></div>;
  if (priv && !pv.data) return <div>{picker}<p className="text-[14px] text-muted">Reading your private balance…</p></div>;
  const flow =
    kind === "send" ? <SendFlow close={close} token={token} /> :
    kind === "unshield" ? <UnshieldFlow close={close} token={token} /> :
    kind === "merge" ? <MergeFlow close={close} token={token} /> : <PublicSendFlow close={close} token={token} />;
  return <>{picker}{flow}</>;
}

function Gate({ text, action, error }: { text: string; action: React.ReactNode; error?: string | null }) {
  return (
    <div>
      <p className="text-[14px] leading-5 text-ink/70">{text}</p>
      <div className="mt-4">{action}</div>
      {error && <StatusNote tone="err" className="mt-4">{error}</StatusNote>}
    </div>
  );
}

function useRun() {
  const [run, setRun] = useState<Run>({ phase: "idle" });
  const refresh = useRefreshAll();
  const go = async (fn: (on: (p: Phase) => void) => Promise<string>, after?: (hash: string) => void) => {
    setRun({ phase: "idle" });
    try {
      const hash = await fn((p) => setRun((r) => ({ ...r, phase: p })));
      setRun({ phase: "done", hash });
      after?.(hash);
      refresh();
    } catch (e) {
      setRun((r) => ({ phase: "error", error: friendlyError(e), label: r.phase }));
    }
  };
  return { run, go, busy: run.phase !== "idle" && run.phase !== "done" && run.phase !== "error" };
}

function Progress({ run, proof }: { run: Run; proof: boolean }) {
  if (run.phase === "idle") return null;
  return (
    <div className="mt-5 rounded-2xl bg-well p-4">
      <LiveSteps steps={stepsFor(proof, run.phase === "error" ? "error" : run.phase, run.phase === "error", run.hash)} />
      {run.phase === "error" && <StatusNote tone="err" className="mt-3">{run.error}</StatusNote>}
    </div>
  );
}

function Done({ hash, text, close }: { hash: string; text: string; close: () => void }) {
  return (
    <div className="mt-5 space-y-3">
      <StatusNote tone="ok">
        {text} <span className="mt-1 block"><TxLink hash={hash} label="View on Stellar Expert" /></span>
      </StatusNote>
      <Button variant="dark" className="w-full" onClick={close}>
        Done
      </Button>
    </div>
  );
}

function SetupFlow({ token }: { token: string }) {
  const { wallets } = useSession();
  const wallet = wallets[token] ?? null;
  const t = tokenByContract(token);
  const { run, go, busy } = useRun();
  return (
    <div>
      <p className="text-[14px] leading-5 text-ink/70">
        First, set up your private {t.symbol} balance. Coffer makes a proof in your browser that links your private key to this account. You do this once.
      </p>
      <ul className="mt-3 space-y-1.5 text-[13px] text-muted">
        <li className="flex gap-2"><Icon name="auditor" size={15} /> Your account is registered with the Testnet auditor (id 0), who can read amounts for compliance.</li>
        <li className="flex gap-2"><Icon name="proof" size={15} /> The proof takes a few seconds.</li>
      </ul>
      <Progress run={run} proof />
      {run.phase !== "done" && (
        <Button variant="dark" className="mt-5 w-full" icon="shield" loading={busy} onClick={() => void go((on) => wallet!.register(on))}>
          Set up private balance
        </Button>
      )}
      {run.phase === "done" && run.hash && <StatusNote tone="ok" className="mt-4">Private balance is set up. You can continue.</StatusNote>}
    </div>
  );
}

function ShieldSetup({ token }: { token: string }) {
  const { wallets, unlockToken, signer, unlockError } = useSession();
  const t = tokenByContract(token);
  const refresh = useRefreshAll();
  const [step, setStep] = useState<"idle" | "key" | Phase | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const busy = step === "key" || step === "proving" || step === "signing" || step === "submitting";
  const needsKey = !wallets[token];
  const order: ("key" | Phase)[] = [...(needsKey || step === "key" ? (["key"] as const) : []), "proving", "signing", "submitting"];
  const labels: Record<string, string> = { key: "Sign in wallet…", proving: "Making proof…", signing: "Confirm setup…", submitting: "Sending…" };
  const go = async () => {
    setError(null);
    try {
      let opened: CofferWallet | null = wallets[token] ?? null;
      if (!opened) {
        setStep("key");
        opened = await unlockToken(token);
      }
      if (!opened) { setStep("error"); return; }
      const v = await opened.view().catch(() => null);
      if (!v?.registered) await opened.register((p) => setStep(p));
      setStep("done");
      refresh();
    } catch (e) {
      setError(friendlyError(e));
      setStep("error");
    }
  };
  const at = step === "idle" || step === "error" ? -1 : step === "done" ? order.length : order.indexOf(step as "key" | Phase);
  return (
    <div>
      <p className="text-[14px] leading-5 text-ink/70">
        Before you shield {t.underlyingSymbol} for the first time, you need to set up your private {t.symbol} balance. You only do this once.
      </p>
      {needsKey && signer?.kind === "varial" && (
        <p className="mt-2 text-[13px] leading-5 text-muted">Varial Wallet will ask you to sign to create your private key, then confirm the one-time setup.</p>
      )}
      {step !== "idle" && (
        <div className="mt-5 rounded-2xl bg-well p-4">
          <LiveSteps steps={order.map((p, i) => ({ label: labels[p]!, state: (at > i ? "done" : at === i ? "now" : "wait") as LiveState }))} />
          {step === "error" && <StatusNote tone="err" className="mt-3">{error ?? unlockError ?? "Setup didn't finish. Please try again."}</StatusNote>}
        </div>
      )}
      <Button variant="dark" className="mt-5 w-full" icon="shield" loading={busy} disabled={step === "done"} onClick={() => void go()}>
        {step === "done" ? "Opening Shield…" : "Set up private balance"}
      </Button>
    </div>
  );
}

function RecipientField({ value, onChange, allowSafe }: { value: string; onChange: (v: string) => void; allowSafe?: boolean }) {
  const { contacts, signer } = useSession();
  const others = contacts.filter((c) => c.address !== signer?.publicKey);
  return (
    <Field label="To" hint={value && !isG(value) && !(allowSafe && isC(value)) ? (allowSafe ? "Enter a Stellar account (G…) or a Safe (C…)." : "Enter a Stellar account that starts with G.") : undefined}>
      <input value={value} onChange={(e) => onChange(e.target.value.trim())} placeholder={allowSafe ? "G… or C…" : "G…"} aria-label="To" spellCheck={false} className={`${inputCls} font-mono text-[13px]`} />
      {others.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {others.slice(0, 6).map((c) => (
            <button
              key={c.address}
              type="button"
              onClick={() => onChange(c.address)}
              className={`inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full py-1 pr-2.5 pl-1 text-[12px] ring-1 ring-inset ${value === c.address ? "bg-ink text-on-ink ring-ink" : "bg-surface ring-ink/[0.08] hover:bg-well"}`}
            >
              <PersonAvatar seed={c.address} size={20} />
              <span className="truncate">{c.name}</span>
            </button>
          ))}
        </div>
      )}
    </Field>
  );
}

function SendFlow({ close, token }: { close: () => void; token: string }) {
  const { wallets, addNote, signer } = useSession();
  const wallet = wallets[token] ?? null;
  const t = tokenByContract(token);
  const pv = usePrivateView(token);
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const { run, go, busy } = useRun();
  const toInfo = useAccountInfo(isG(to) || isC(to) ? to : null);
  const amount = parseAmount(amt);
  const max = pv.data?.spendable ?? 0n;
  const toReady = toInfo.data?.confidential.find((c) => c.token === token)?.registered;
  const err = amount && amount > max ? "That's more than your spendable private balance." : (isG(to) || isC(to)) && toInfo.data && !toReady ? "This account hasn't set up a private balance yet." : to === signer?.publicKey ? "That's your own account." : null;
  if (run.phase === "done" && run.hash) return <Done hash={run.hash} text={`Sent ${amt} ${t.symbol} privately. Only you, the recipient and the auditor can see the amount.`} close={close} />;
  return (
    <fieldset disabled={busy} className="space-y-4">
      <RecipientField value={to} onChange={setTo} allowSafe />
      <AmountWell label="Amount" value={amt} onChange={setAmt} suffix={<span className="text-[14px] text-ink/60">{t.symbol}</span>} hint={`Spendable: ${fmtAmount(max)} ${t.symbol}`} max={() => setAmt(fmtAmount(max, 7, 7).replace(/,/g, ""))} />
      {err && <StatusNote tone="warn">{err}</StatusNote>}
      <Progress run={run} proof />
      <Button
        variant="dark"
        className="w-full"
        icon="lock"
        loading={busy}
        disabled={!amount || !(isG(to) || isC(to)) || !!err || !toReady}
        onClick={() => void go((on) => wallet!.sendPrivately(to, amount!, on), (h) => addNote(h, `${fmtAmount(amount!)} ${t.symbol}`))}
      >
        Send privately
      </Button>
    </fieldset>
  );
}

function ShieldFlow({ close, token }: { close: () => void; token: string }) {
  const { wallets, signer } = useSession();
  const wallet = wallets[token] ?? null;
  const t = tokenByContract(token);
  const u = t.underlyingSymbol;
  const acct = useAccountInfo(signer?.publicKey);
  const [amt, setAmt] = useState("");
  const { run, go, busy } = useRun();
  const amount = parseAmount(amt);
  const circle = isBorrowUsdc(t.contract);
  const held = publicBalanceFor(acct.data?.balances, t);
  const pub = BigInt(held?.amount ?? "0");
  const refresh = useRefreshAll();
  const [trustBusy, setTrustBusy] = useState(false);
  const [trustErr, setTrustErr] = useState<string | null>(null);
  const needsTrustline = circle && !!acct.data && !held;
  const room = u === "XLM" ? (pub > 30_000_000n ? pub - 30_000_000n : 0n) : pub; // keep 3 XLM for reserves and fees
  if (run.phase === "done" && run.hash) return <Done hash={run.hash} text={`Shielded ${amt} ${u}. It's in your pending balance; merge it to spend.`} close={close} />;
  if (needsTrustline) {
    return (
      <div className="space-y-4">
        <p className="text-[14px] leading-5 text-ink/70">Add the {t.name} trustline first so your account can hold and shield this USDC.</p>
        {trustErr && <StatusNote tone="err">{trustErr}</StatusNote>}
        <Button
          variant="dark"
          className="w-full"
          loading={trustBusy}
          onClick={() => {
            if (!signer || !t.issuer) return;
            setTrustBusy(true);
            setTrustErr(null);
            void addTrustline(signer, "USDC", t.issuer)
              .then(() => refresh())
              .catch((e) => setTrustErr(friendlyError(e)))
              .finally(() => setTrustBusy(false));
          }}
        >
          Add {t.name.replace(" USDC", "")} USDC trustline
        </Button>
      </div>
    );
  }
  return (
    <fieldset disabled={busy} className="space-y-4">
      <AmountWell label="Amount to shield" value={amt} onChange={setAmt} suffix={<span className="text-[14px] text-ink/60">{u}</span>} hint={`Public ${u === "USDC" ? (circle ? t.name : "Coffer faucet USDC") : u} available: ${fmtAmount(room)}`} max={() => setAmt(fmtAmount(room, 7, 7).replace(/,/g, ""))} />
      <p className="text-[13px] leading-5 text-muted">The amount you shield is visible on chain. After that, your balance and payments stay private.</p>
      {amount && amount > room && <StatusNote tone="warn">That's more than you can shield right now.</StatusNote>}
      <Progress run={run} proof={false} />
      <Button variant="dark" className="w-full" icon="shield" loading={busy} disabled={!amount || amount > room} onClick={() => void go((on) => (wallet ? wallet.shield(amount!, on) : shieldIntoSafe(signer!, signer!.publicKey, amount!, on, t)))}>
        Shield
      </Button>
    </fieldset>
  );
}

function UnshieldFlow({ close, token }: { close: () => void; token: string }) {
  const { wallets } = useSession();
  const wallet = wallets[token] ?? null;
  const t = tokenByContract(token);
  const pv = usePrivateView(token);
  const [amt, setAmt] = useState("");
  const { run, go, busy } = useRun();
  const amount = parseAmount(amt);
  const max = pv.data?.spendable ?? 0n;
  if (run.phase === "done" && run.hash) return <Done hash={run.hash} text={`Unshielded ${amt} ${t.symbol} back to public ${t.underlyingSymbol}.`} close={close} />;
  return (
    <fieldset disabled={busy} className="space-y-4">
      <AmountWell label="Amount to unshield" value={amt} onChange={setAmt} suffix={<span className="text-[14px] text-ink/60">{t.symbol}</span>} hint={`Spendable: ${fmtAmount(max)} ${t.symbol}`} max={() => setAmt(fmtAmount(max, 7, 7).replace(/,/g, ""))} />
      <p className="text-[13px] leading-5 text-muted">The amount becomes public when it lands in your normal {t.underlyingSymbol} balance.</p>
      {amount && amount > max && <StatusNote tone="warn">That's more than your spendable private balance.</StatusNote>}
      <Progress run={run} proof />
      <Button variant="dark" className="w-full" icon="unlock" loading={busy} disabled={!amount || amount > max} onClick={() => void go((on) => wallet!.unshield(amount!, on))}>
        Unshield
      </Button>
    </fieldset>
  );
}

function MergeFlow({ close, token }: { close: () => void; token: string }) {
  const { wallets } = useSession();
  const wallet = wallets[token] ?? null;
  const t = tokenByContract(token);
  const pv = usePrivateView(token);
  const { run, go, busy } = useRun();
  const pending = pv.data?.pending ?? 0n;
  if (run.phase === "done" && run.hash) return <Done hash={run.hash} text="Merged. Your pending funds are now spendable." close={close} />;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-well p-4">
        <div className="text-[13px] text-muted">Pending incoming</div>
        <div className="mt-1 text-[28px] leading-none tracking-[-0.04em] tabular-nums">{fmtAmount(pending)} <span className="text-[15px] text-ink/50">{t.symbol}</span></div>
        <p className="mt-2 text-[12px] leading-4 text-muted">Shielded funds and private payments you receive wait here until you merge them.</p>
      </div>
      <Progress run={run} proof={false} />
      <Button variant="dark" className="w-full" icon="merge" loading={busy} disabled={pending === 0n} onClick={() => void go((on) => wallet!.merge(on))}>
        {pending === 0n ? "Nothing to merge" : "Merge pending"}
      </Button>
    </div>
  );
}

function PublicSendFlow({ close, token }: { close: () => void; token: string }) {
  const t = tokenByContract(token);
  const u = t.underlyingSymbol;
  const xlm = u === "XLM";
  const { signer } = useSession();
  const acct = useAccountInfo(signer?.publicKey);
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const toInfo = useAccountInfo(isG(to) ? to : null);
  const { run, go, busy } = useRun();
  const amount = parseAmount(amt);
  const pub = BigInt(publicBalanceFor(acct.data?.balances, t)?.amount ?? "0");
  const room = xlm ? (pub > 20_000_000n ? pub - 20_000_000n : 0n) : pub;
  const newAcct = xlm && toInfo.data && !toInfo.data.funded;
  const err = amount && amount > room ? "That's more than you can send." : newAcct && amount && amount < 10_000_000n ? "A new account needs at least 1 XLM to open." : to === signer?.publicKey ? "That's your own account." : null;
  if (run.phase === "done" && run.hash) return <Done hash={run.hash} text={`Sent ${amt} ${u} publicly.`} close={close} />;
  return (
    <fieldset disabled={busy} className="space-y-4">
      <RecipientField value={to} onChange={setTo} />
      <AmountWell label="Amount" value={amt} onChange={setAmt} suffix={<span className="text-[14px] text-ink/60">{u}</span>} hint={`Available: ${fmtAmount(room)} ${u}`} max={() => setAmt(fmtAmount(room, 7, 7).replace(/,/g, ""))} />
      {newAcct && <p className="text-[13px] text-muted">This account is new on Testnet. Your payment will open it.</p>}
      {err && <StatusNote tone="warn">{err}</StatusNote>}
      <Progress run={run} proof={false} />
      <Button variant="dark" className="w-full" icon="send" loading={busy} disabled={!amount || !isG(to) || !!err || !toInfo.data} onClick={() => void go((on) => sendPublicXlm(signer!, to, amount!, !!toInfo.data?.funded, on, t))}>
        Send publicly
      </Button>
    </fieldset>
  );
}

const FAUCET_AMOUNTS: Record<string, string> = { USDC: "10,000", EURC: "10,000", WBTC: "1", USDT: "10,000" };

/** One-click Testnet faucet: Friendbot XLM plus Coffer's test USDC, EURC, WBTC and USDT. */
export function FaucetList({ compact }: { compact?: boolean }) {
  const { signer } = useSession();
  const refresh = useRefreshAll();
  const acct = useAccountInfo(signer?.publicKey);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "ok" | "err" | "warn"; text: string } | null>(null);
  const funded = acct.data?.funded;
  const mint = async (code: string) => {
    if (!signer) return;
    setBusy(code);
    setNote(null);
    const t = DEFAULT_TOKENS.find((x) => x.underlyingSymbol === code);
    if (t?.issuer && !acct.data?.balances.some((b) => b.code === code && b.issuer === t.issuer)) {
      // Tidepool USDC / USDT are classic Stellar assets: the account adds a trustline (one signature) before the faucet pays it.
      try {
        await addTrustline(signer, code, t.issuer);
      } catch (e) {
        setNote({ tone: "err", text: e instanceof Error ? e.message : `Adding ${code} didn't go through` });
        setBusy(null);
        return;
      }
    }
    const r = await fetch("/api/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: signer.publicKey, token: code }) });
    const j = (await r.json()) as { error?: string };
    const got = code === "XLM" ? "Added 10,000 test XLM." : `Added ${FAUCET_AMOUNTS[code]} test ${code}.`;
    setNote({ tone: r.ok ? "ok" : r.status === 409 ? "warn" : "err", text: r.ok ? got : (j.error ?? "The faucet is busy. Try again in a minute.") });
    setBusy(null);
    refresh();
  };
  const codes = ["XLM", ...DEFAULT_TOKENS.filter((t) => t.underlyingSymbol !== "XLM").map((t) => t.underlyingSymbol)];
  return (
    <div>
      <div className={`grid gap-2 ${compact ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" : "grid-cols-1"}`}>
        {codes.map((code) => {
          const blocked = code !== "XLM" && funded === false;
          return (
            <div key={code} className={`flex items-center gap-3 rounded-2xl bg-surface ring-1 ring-inset ring-ink/[0.07] ${compact ? "p-2.5" : "px-3 py-2"}`}>
              <TokenLogo symbol={code} size={compact ? 28 : 32} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[14px]">{code}</div>
                {!compact && <div className="truncate text-[12px] text-muted">{code === "XLM" ? "10,000 test XLM from Friendbot" : `${FAUCET_AMOUNTS[code]} test ${code}`}</div>}
              </div>
              <button
                type="button"
                onClick={() => void mint(code)}
                disabled={!signer || !!busy || blocked}
                aria-label={`Get test ${code}`}
                title={blocked ? "Get test XLM first" : `Get test ${code}`}
                className="grid h-9 w-9 shrink-0 cursor-pointer place-items-center rounded-full bg-well text-ink/70 transition-colors hover:bg-ink hover:text-on-ink disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Icon name={busy === code ? "refresh" : "faucet"} size={16} className={busy === code ? "animate-spin" : ""} />
              </button>
            </div>
          );
        })}
      </div>
      {note && <StatusNote tone={note.tone} className="mt-3">{note.text}</StatusNote>}
    </div>
  );
}

export function FundButton() {
  return <FaucetList />;
}

function FundFlow() {
  const { signer } = useSession();
  const [shown, setShown] = useState(false);
  useEffect(() => setShown(true), []);
  if (!signer) return <Gate text="Connect a wallet to see your address." action={<ConnectButton />} />;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-well p-4">
        <div className="text-[14px]">Testnet faucet</div>
        <p className="mt-1 text-[13px] leading-5 text-muted">Get test XLM from Friendbot, then test USDC, EURC, WBTC and USDT from Coffer. Shield them to make them private.</p>
        <div className="mt-3">
          <FundButton />
        </div>
      </div>
      <div className="rounded-2xl bg-well p-4">
        <div className="text-[14px]">Receive</div>
        <div className="mt-3 grid place-items-center rounded-xl bg-white p-4">{shown && <QRCodeSVG value={signer.publicKey} size={156} />}</div>
        <div className="mt-3 flex min-w-0 items-center gap-1">
          <span className="min-w-0 flex-1 truncate font-mono text-[12px]" title={signer.publicKey}>
            {signer.publicKey}
          </span>
          <CopyButton value={signer.publicKey} label="Copy address" />
        </div>
        <p className="mt-1 text-[12px] text-muted">Testnet only. Private payments need the sender to use Coffer or another confidential-token wallet.</p>
      </div>
    </div>
  );
}

/* ───────────── Safe flows: every action becomes a proposal the co-signers approve ───────────── */

function SafeFlow({ kind, close, address, token, setToken }: { kind: TxKind; close: () => void; address: string } & TokenPick) {
  const { signer } = useSession();
  const safe = useSafe(address);
  const acct = useAccountInfo(signer?.publicKey);
  const safeAcct = useAccountInfo(kind === "shield" ? address : null);
  const pv = useSafePrivateView(safe.session, token);
  const proposals = useProposals(address);
  const picker = <div className="mb-4"><TokenField token={token} setToken={setToken} side={kind === "public-send" || kind === "shield" ? "public" : "confidential"} balances={kind === "shield" ? safeAcct.data?.balances : undefined} /></div>;
  if (kind === "fund") return <SafeFundFlow address={address} token={token} setToken={setToken} />;
  if (!signer) return <Gate text="Connect a co-signer's wallet to propose a transaction." action={<ConnectButton />} />;
  if (safe.isLoading) return <p className="text-[14px] text-muted">Reading the Safe…</p>;
  if (!safe.isOwner) return <Gate text="Only this Safe's co-signers can propose transactions. You can still add funds." action={null} />;
  if (acct.data && !acct.data.funded) return <Gate text="Your account needs test XLM to pay network fees." action={<FundButton />} />;
  if (!safe.session) return <UnlockSafe address={address} />;
  if (!pv.data) return <p className="text-[14px] text-muted">Reading the Safe&apos;s private balance…</p>;
  if (!pv.data.registered && kind !== "public-send") {
    const waiting = proposals.data?.find((p) => p.kind === "register" && p.status === "pending" && (p.token ?? DEFAULT_TOKENS[0]!.contract) === token);
    return <>{picker}{waiting ? (
      <Gate text="This Safe's private balance isn't set up yet. Approve and execute “Set up private balance” in the queue first." action={<Button variant="dark" onClick={close}>See the queue</Button>} />
    ) : (
      <SafePropose kind="register" session={safe.session} close={close} threshold={safe.threshold} token={token} />
    )}</>;
  }
  return <>{picker}<SafePropose kind={kind} session={safe.session} close={close} threshold={safe.threshold} token={token} /></>;
}

function SafePropose({ kind, session, close, threshold, token }: { kind: Exclude<TxKind, "fund"> | "register"; session: SafeSession; close: () => void; threshold: number; token: string }) {
  const t = tokenByContract(token);
  const { signer } = useSession();
  const address = session.record.address;
  const pv = useSafePrivateView(session, token);
  const pub = useAccountInfo(address);
  const [to, setTo] = useState("");
  const [amt, setAmt] = useState("");
  const { run, go, busy } = useRun();
  const toInfo = useAccountInfo(kind === "send" && (isG(to) || /^C[A-Z2-7]{55}$/.test(to)) ? to : null);
  const amount = parseAmount(amt);
  const spend = pv.data?.spendable ?? 0n;
  const pubXlm = BigInt(publicBalanceFor(pub.data?.balances, t)?.amount ?? "0");
  const max = kind === "send" || kind === "unshield" ? spend : kind === "shield" || kind === "public-send" ? pubXlm : 0n;
  const unit = kind === "send" || kind === "unshield" ? t.symbol : t.underlyingSymbol;
  const needsTo = kind === "send" || kind === "public-send";
  const needsAmount = kind !== "merge" && kind !== "register";
  const toOk = !needsTo || isG(to) || (kind === "send" && /^C[A-Z2-7]{55}$/.test(to));
  const err =
    needsAmount && amount && amount > max ? "That's more than the Safe has for this." :
    kind === "send" && toInfo.data && !toInfo.data.confidential.find((c) => c.token === token)?.registered ? "This account hasn't set up a private balance yet." :
    kind === "merge" && (pv.data?.pending ?? 0n) === 0n ? "Nothing is waiting to be merged." : null;
  const action = (): Action =>
    kind === "register" ? { kind: "register", auditorId: session.record.auditorId } :
    kind === "send" ? { kind: "send", to, amount: amount! } :
    kind === "shield" ? { kind: "shield", amount: amount!, from: address } :
    kind === "unshield" ? { kind: "unshield", amount: amount!, to: address } :
    kind === "merge" ? { kind: "merge" } : { kind: "public-send", to, amount: amount! };
  const proof = kind === "register" || kind === "send" || kind === "unshield";
  if (run.phase === "done")
    return (
      <div className="space-y-3">
        <StatusNote tone="ok">Proposed and signed by you. It runs once {threshold} co-signers approve, then anyone can execute it from the queue.</StatusNote>
        <Button variant="dark" className="w-full" onClick={close}>Done</Button>
      </div>
    );
  return (
    <fieldset disabled={busy} className="space-y-4">
      {kind === "register" && <p className="text-[14px] leading-5 text-ink/70">First, set up the Safe&apos;s private {t.symbol} balance. Coffer makes a proof in your browser and puts the setup in the queue for co-signers to approve.</p>}
      {kind === "merge" && (
        <div className="rounded-2xl bg-well p-4">
          <div className="text-[13px] text-muted">Pending incoming</div>
          <div className="mt-1 text-[26px] leading-none tracking-[-0.04em] tabular-nums">{fmtAmount(pv.data?.pending ?? 0n)} <span className="text-[14px] text-ink/50">{t.symbol}</span></div>
        </div>
      )}
      {needsTo && <RecipientField value={to} onChange={setTo} allowSafe={kind === "send"} />}
      {needsAmount && (
        <AmountWell label="Amount" value={amt} onChange={setAmt} suffix={<span className="text-[14px] text-ink/60">{unit}</span>} hint={`Safe ${kind === "send" || kind === "unshield" ? "spendable" : `public ${t.underlyingSymbol}`}: ${fmtAmount(max)}`} max={() => setAmt(fmtAmount(max, 7, 7).replace(/,/g, ""))} />
      )}
      {kind === "unshield" && <p className="text-[13px] text-muted">The {t.underlyingSymbol} goes to the Safe&apos;s public balance.</p>}
      {err && <StatusNote tone="warn">{err}</StatusNote>}
      <p className="text-[12px] text-muted">Needs {threshold} co-signer approvals. Yours is added now.</p>
      <Progress run={run} proof={proof} />
      <Button
        variant="dark"
        className="w-full"
        icon="plus"
        loading={busy}
        disabled={!!err || (needsAmount && !amount) || !toOk || (needsTo && !to) || (kind === "send" && !toInfo.data)}
        onClick={() => void go(async (on) => (await session.propose(action(), signer!, on, token)).id)}
      >
        Propose
      </Button>
    </fieldset>
  );
}

function SafeFundFlow({ address, token, setToken }: { address: string } & TokenPick) {
  const { signer } = useSession();
  const t = tokenByContract(token);
  const u = t.underlyingSymbol;
  const safeAcct = useAccountInfo(address);
  const [amt, setAmt] = useState("");
  const [mode, setMode] = useState<"public" | "private">("public");
  const { run, go, busy } = useRun();
  const amount = parseAmount(amt);
  const registered = safeAcct.data?.confidential.find((c) => c.token === token)?.registered;
  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-well p-4">
        <div className="text-[14px]">Safe address</div>
        <div className="mt-3 grid place-items-center rounded-xl bg-white p-4"><QRCodeSVG value={address} size={140} /></div>
        <div className="mt-3 flex min-w-0 items-center gap-1">
          <span className="min-w-0 flex-1 truncate font-mono text-[12px]" title={address}>{address}</span>
          <CopyButton value={address} label="Copy address" />
        </div>
      </div>
      <TokenField token={token} setToken={setToken} side="public" />
      {!signer ? (
        <Gate text="Connect a wallet to add funds from it." action={<ConnectButton />} />
      ) : run.phase === "done" && run.hash ? (
        <StatusNote tone="ok">{mode === "public" ? `Sent ${amt} ${u} to the Safe.` : `Shielded ${amt} ${u} into the Safe. Co-signers merge it to spend.`} <TxLink hash={run.hash} /></StatusNote>
      ) : (
        <fieldset disabled={busy} className="space-y-3">
          <div className="flex gap-1.5">
            {(["public", "private"] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} className={`cursor-pointer rounded-full px-3.5 py-1.5 text-[13px] ${mode === m ? "bg-ink text-on-ink" : "bg-well text-ink/60"}`}>
                {m === "public" ? `Send ${u}` : "Shield privately"}
              </button>
            ))}
          </div>
          {mode === "private" && !registered && <StatusNote tone="warn">The Safe needs its private {t.symbol} balance set up before it can receive shielded {u}.</StatusNote>}
          <AmountWell label="Amount from your wallet" value={amt} onChange={setAmt} suffix={<span className="text-[14px] text-ink/60">{u}</span>} />
          <Progress run={run} proof={false} />
          <Button variant="dark" className="w-full" icon={mode === "public" ? "send" : "shield"} loading={busy} disabled={!amount || (mode === "private" && !registered)}
            onClick={() => void go((on) => (mode === "public" ? fundSafePublic(signer, address, amount!, on, t) : shieldIntoSafe(signer, address, amount!, on, t)))}>
            {mode === "public" ? "Send to Safe" : "Shield into Safe"}
          </Button>
        </fieldset>
      )}
    </div>
  );
}
