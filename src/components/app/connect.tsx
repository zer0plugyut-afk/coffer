"use client";

import { useEffect, useState } from "react";
import { short } from "@/lib/config";
import { friendlyError } from "@/lib/client/engine";
import { useAccountInfo, useRefreshAll, useSession } from "@/lib/client/session";
import { varialInstalled } from "@/lib/client/signers";
import { hasPasskeyWallet, loadVault } from "@/lib/client/passkey-wallet";
import { PasskeyFlow } from "./passkey";
import { Dropdown, DropItem, DropLabel, DropSep, Modal } from "../kite/extra";
import { Icon } from "../kite/icons";
import { Button, StatusNote } from "../kite/ui";
import { AccountAvatar } from "./bits";

export function ConnectButton({ size = "md", variant = "dark" }: { size?: "sm" | "md" | "lg"; variant?: "dark" | "primary" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} icon="wallet" onClick={() => setOpen(true)}>
        Connect wallet
      </Button>
      <ConnectModal open={open} onOpenChange={setOpen} />
    </>
  );
}

export function ConnectModal({ open, onOpenChange, start }: { open: boolean; onOpenChange: (o: boolean) => void; start?: "passkey" | "passkey-backup" }) {
  const { connect } = useSession();
  const [view, setView] = useState<"choices" | "passkey">(start?.startsWith("passkey") ? "passkey" : "choices");
  const [hasPasskey, setHasPasskey] = useState(false);
  const [passkeyNeedsPasskey, setPasskeyNeedsPasskey] = useState(true);
  const [busy, setBusy] = useState<"varial" | "burner" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hasVarial, setHasVarial] = useState<boolean | null>(null);
  useEffect(() => {
    if (open) {
      void varialInstalled().then(setHasVarial);
      setView(start?.startsWith("passkey") ? "passkey" : "choices");
      setErr(null);
      const v = loadVault();
      setHasPasskey(!!v && hasPasskeyWallet());
      setPasskeyNeedsPasskey(!v || !!v.credentialId);
    }
  }, [open, start]);
  const go = async (k: "varial" | "burner") => {
    setBusy(k);
    setErr(null);
    try {
      await connect(k);
      onOpenChange(false);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Connect">
      {view === "passkey" ? (
        <PasskeyFlow onDone={() => onOpenChange(false)} onBack={start ? undefined : () => setView("choices")} start={start === "passkey-backup" ? "backup" : undefined} />
      ) : (
      <>
      <p className="text-[14px] leading-5 text-muted">Coffer runs on Stellar Testnet. Pick how you want to sign.</p>
      <div className="mt-4 space-y-2">
        <Choice
          icon="proof"
          title={hasPasskey ? "Passkey wallet" : "Create wallet with passkey"}
          text={hasPasskey ? (passkeyNeedsPasskey ? "Unlock with Face ID, Touch ID or your device passkey." : "Unlock with your passcode.") : "Unlock with Face ID, Touch ID or your device passkey. Saved securely on this device."}
          onClick={() => setView("passkey")}
        />
        <Choice
          icon="wallet"
          logo
          title="Varial Wallet"
          text={hasVarial === false ? "Not found in this browser. Install Varial Wallet and set it to Testnet." : "Your Stellar wallet extension, set to Testnet."}
          busy={busy === "varial"}
          disabled={hasVarial === false}
          onClick={() => go("varial")}
        />
        <Choice icon="key" title="Test key in this browser" text="A Testnet-only key saved in this browser. Good for trying Coffer in one click." busy={busy === "burner"} onClick={() => go("burner")} />
      </div>
      {hasVarial === false && (
        <a href="https://varialwallet.com/" target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-[13px] text-ink/70 hover:text-ink">
          Get Varial Wallet <Icon name="external" size={12} />
        </a>
      )}
      {err && <StatusNote tone="err" className="mt-4">{err}</StatusNote>}
      </>
      )}
    </Modal>
  );
}

function Choice({ icon, logo, title, text, onClick, busy, disabled }: { icon: "wallet" | "key" | "proof"; logo?: boolean; title: string; text: string; onClick: () => void; busy?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className="group flex w-full cursor-pointer items-center gap-3 rounded-2xl bg-well p-4 text-left ring-1 ring-inset ring-transparent transition-colors hover:bg-surface hover:ring-ink/[0.07] disabled:cursor-not-allowed disabled:opacity-50"
    >
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${logo ? "bg-white ring-1 ring-inset ring-ink/[0.08]" : "bg-ink text-on-ink"}`}>
        {logo && !busy ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/wallets/varial-mark.svg" alt="" width={22} height={22} className="h-[22px] w-[22px]" />
        ) : busy ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" /> : <Icon name={icon} size={18} />}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block text-[15px] tracking-[-0.02em]">{title}</span>
        <span className="mt-0.5 block text-[12px] leading-4 text-muted">{text}</span>
      </span>
      <Icon name="arrow-right" size={16} className="text-ink/30" />
    </button>
  );
}

/** Header wallet pill: address with copy, Testnet faucet, and switching/disconnecting. */
export function WalletPill() {
  const { signer, disconnect, lockPasskey, ready } = useSession();
  const [backupOpen, setBackupOpen] = useState(false);
  const acct = useAccountInfo(signer?.publicKey);
  const refresh = useRefreshAll();
  const [connectOpen, setConnectOpen] = useState(false);
  const [fund, setFund] = useState<{ busy: boolean; note?: { tone: "ok" | "err" | "warn"; text: string } }>({ busy: false });
  if (!ready) return <span className="h-10 w-32 animate-pulse rounded-full bg-ink/[0.05]" />;
  if (!signer)
    return (
      <>
        <Button variant="dark" icon="wallet" onClick={() => setConnectOpen(true)} className="!h-10 !px-4">
          <span className="hidden sm:inline">Connect</span>
        </Button>
        <ConnectModal open={connectOpen} onOpenChange={setConnectOpen} />
      </>
    );
  const a = signer.publicKey;
  const xlm = acct.data?.balances.find((b) => b.code === "XLM");
  const faucet = async () => {
    setFund({ busy: true });
    const r = await fetch("/api/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address: a }) });
    const j = (await r.json()) as { error?: string };
    setFund({ busy: false, note: r.ok ? { tone: "ok", text: "Added 10,000 test XLM." } : { tone: r.status === 409 ? "warn" : "err", text: j.error ?? "Friendbot didn't respond." } });
    refresh();
  };
  return (
    <>
      <Dropdown
        align="end"
        trigger={
          <button type="button" className="flex h-10 min-w-0 cursor-pointer items-center gap-2 rounded-full bg-surface py-0 pr-3 pl-1.5 ring-1 ring-inset ring-ink/[0.06] shadow-[0_2px_2px_rgba(0,0,0,0.04)] outline-none">
            <AccountAvatar seed={a} size={28} />
            <span className="hidden max-w-[120px] truncate font-mono text-[12px] sm:block">{short(a, 4)}</span>
            {signer.kind === "burner" && <span className="hidden rounded-full bg-tail/25 px-1.5 py-0.5 text-[10px] text-tail-ink md:inline">Test key</span>}
            {signer.kind === "passkey" && <span className="hidden rounded-full bg-tail/25 px-1.5 py-0.5 text-[10px] text-tail-ink md:inline">Passkey</span>}
            <Icon name="caret" size={14} className="text-ink/45" />
          </button>
        }
      >
        <DropLabel>{signer.kind === "burner" ? "Test key in this browser · Testnet" : signer.kind === "passkey" ? "Passkey wallet · Testnet" : "Varial Wallet · Testnet"}</DropLabel>
        <div className="flex items-center gap-1 px-3 pb-2">
          <span className="min-w-0 flex-1 truncate font-mono text-[12px]" title={a}>
            {short(a, 8)}
          </span>
          <CopyInline value={a} />
        </div>
        <div className="px-3 pb-2 text-[12px] text-muted">
          {acct.data ? (acct.data.funded ? `${xlm ? (Number(xlm.amount) / 1e7).toLocaleString(undefined, { maximumFractionDigits: 2 }) : "0"} XLM public` : "Not funded yet") : "…"}
        </div>
        <DropSep />
        <DropItem icon="faucet" onSelect={() => void faucet()}>
          {fund.busy ? "Asking Friendbot…" : "Get test XLM (Friendbot)"}
        </DropItem>
        {signer.kind === "passkey" && (
          <DropItem icon="key" onSelect={() => setBackupOpen(true)}>
            Back up key
          </DropItem>
        )}
        <DropItem icon="refresh" onSelect={() => setConnectOpen(true)}>
          Switch account
        </DropItem>
        {signer.kind === "passkey" ? (
          <DropItem icon="lock" onSelect={lockPasskey}>
            Lock wallet
          </DropItem>
        ) : (
          <DropItem icon="logout" onSelect={disconnect}>
            Disconnect
          </DropItem>
        )}
      </Dropdown>
      {fund.note && (
        <div className="fixed right-4 bottom-4 z-50 max-w-[340px]">
          <StatusNote tone={fund.note.tone}>
            <span className="flex items-start justify-between gap-3">
              {fund.note.text}
              <button type="button" aria-label="Dismiss" onClick={() => setFund({ busy: false })} className="cursor-pointer text-ink/50 hover:text-ink">
                <Icon name="x" size={14} />
              </button>
            </span>
          </StatusNote>
        </div>
      )}
      <ConnectModal open={connectOpen} onOpenChange={setConnectOpen} />
      <ConnectModal open={backupOpen} onOpenChange={setBackupOpen} start="passkey-backup" />
    </>
  );
}

function CopyInline({ value }: { value: string }) {
  const [d, setD] = useState(false);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        void navigator.clipboard.writeText(value).then(() => {
          setD(true);
          setTimeout(() => setD(false), 1200);
        });
      }}
      aria-label="Copy address"
      className="grid h-7 w-7 cursor-pointer place-items-center rounded-full text-ink/55 hover:bg-well hover:text-ink"
    >
      <Icon name={d ? "check" : "copy"} size={14} />
    </button>
  );
}
