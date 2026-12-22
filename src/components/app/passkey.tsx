"use client";

import { useState } from "react";
import { friendlyError } from "@/lib/client/engine";
import { useSession } from "@/lib/client/session";
import {
  MIN_PASSCODE,
  PasskeyCancelled,
  createPasskeyWallet,
  finishCreateWithPasscode,
  loadVault,
  normalizeSecret,
  passkeyRecoverySecret,
  removePasskeyWallet,
  unlockPasskeyWallet,
  type PasskeySigner,
  type PendingPasskey,
} from "@/lib/client/passkey-wallet";
import { Field, inputCls } from "../kite/extra";
import { Icon } from "../kite/icons";
import { Button, StatusNote } from "../kite/ui";

type Step = "menu" | "import" | "new-passcode" | "unlock-passcode" | "replace" | "created" | "backup" | "remove";

function message(e: unknown): string {
  if (e instanceof PasskeyCancelled) return "The passkey request was cancelled.";
  return friendlyError(e);
}

const shortPk = (a: string) => a.slice(0, 6) + "…" + a.slice(-6);

function SecretBox({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-1 rounded-xl bg-well p-3">
      <span className="min-w-0 flex-1 font-mono text-[12px] break-all">{value}</span>
      <button
        type="button"
        aria-label="Copy recovery key"
        onClick={() => void navigator.clipboard.writeText(value).then(() => (setCopied(true), setTimeout(() => setCopied(false), 1200)))}
        className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-ink/55 hover:bg-surface"
      >
        <Icon name={copied ? "check" : "copy"} size={15} />
      </button>
    </div>
  );
}

/**
 * Passkey wallet steps inside the Connect dialog: create, unlock, import, back up and remove.
 * start="backup" opens straight on the backup view for an already unlocked wallet.
 */
export function PasskeyFlow({ onDone, onBack, start }: { onDone: () => void; onBack?: () => void; start?: "backup" }) {
  const { signer, connectPasskey, lockPasskey } = useSession();
  const [saved, setSaved] = useState(() => loadVault());
  const unlocked = signer?.kind === "passkey";
  const [step, setStep] = useState<Step>(start === "backup" && unlocked ? "backup" : "menu");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingPasskey | null>(null);
  const [replaceThen, setReplaceThen] = useState<"create" | "import">("create");
  const [importKey, setImportKey] = useState("");
  const [code, setCode] = useState("");
  const [code2, setCode2] = useState("");
  const [fresh, setFresh] = useState<PasskeySigner | null>(null);
  const [shown, setShown] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  };

  const finish = (s: PasskeySigner, justCreated: boolean) => {
    connectPasskey(s);
    setSaved(loadVault());
    setPending(null);
    setCode("");
    setCode2("");
    setImportKey("");
    setShown(false);
    if (justCreated) {
      setFresh(s);
      setStep("created");
    } else onDone();
  };

  const create = (secret?: string) =>
    run(async () => {
      const r = await createPasskeyWallet(secret);
      if (r.status === "done") finish(r.signer, true);
      else {
        setPending(r.pending);
        setShown(false);
        setStep("new-passcode");
      }
    });

  const saveWithPasscode = () =>
    run(async () => {
      if (!pending) return;
      if (code !== code2) throw new Error("The two passcodes don't match.");
      const r = await finishCreateWithPasscode(pending, code);
      finish(r.signer, true);
    });

  const unlock = (passcode?: string) =>
    run(async () => {
      const r = await unlockPasskeyWallet(passcode);
      if (r.status === "done") finish(r.signer, false);
      else setStep("unlock-passcode");
    });

  const askReplace = (then: "create" | "import") => {
    setErr(null);
    if (saved) {
      setReplaceThen(then);
      setStep("replace");
    } else if (then === "create") void create();
    else setStep("import");
  };

  const back = (to: Step = "menu") => {
    setErr(null);
    setCode("");
    setCode2("");
    setShown(false);
    setStep(to);
  };

  const importNow = () => {
    try {
      normalizeSecret(importKey);
    } catch (e) {
      setErr(message(e));
      return;
    }
    void create(importKey);
  };

  const recovery = fresh ? passkeyRecoverySecret(fresh) : unlocked ? passkeyRecoverySecret(signer) : null;

  return (
    <div>
      {step === "menu" && (
        <>
          {onBack && (
            <button type="button" onClick={onBack} className="mb-3 inline-flex cursor-pointer items-center gap-1 text-[13px] text-ink/60 hover:text-ink">
              <Icon name="arrow-left" size={13} /> All wallet options
            </button>
          )}
          {saved ? (
            <>
              <div className="rounded-2xl bg-well p-4">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink text-on-ink">
                    <Icon name="proof" size={18} />
                  </span>
                  <div className="min-w-0 leading-tight">
                    <div className="text-[15px] tracking-[-0.02em]">Passkey wallet</div>
                    <div className="mt-0.5 truncate font-mono text-[12px] text-muted">{shortPk(saved.publicKey)}</div>
                  </div>
                </div>
                <p className="mt-3 text-[12px] leading-4 text-muted">Saved securely on this device.</p>
              </div>
              {unlocked && signer?.publicKey === saved.publicKey ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button variant="dark" icon="key" onClick={() => (setShown(false), setStep("backup"))}>Back up recovery key</Button>
                  <Button onClick={onDone}>Done</Button>
                </div>
              ) : (
                <Button variant="dark" icon="proof" loading={busy} className="mt-4 w-full" onClick={() => void unlock()}>
                  {saved.credentialId ? "Unlock with Face ID or Touch ID" : "Unlock with passcode"}
                </Button>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
                <button type="button" onClick={() => askReplace("create")} className="cursor-pointer text-ink/65 hover:text-ink">Create a new passkey wallet</button>
                <button type="button" onClick={() => askReplace("import")} className="cursor-pointer text-ink/65 hover:text-ink">Import a recovery key</button>
                <button type="button" onClick={() => back("remove")} className="cursor-pointer text-[#c0362c] hover:underline">Remove passkey wallet</button>
              </div>
            </>
          ) : (
            <>
              <p className="text-[14px] leading-5 text-muted">Create a Stellar wallet that you unlock with Face ID, Touch ID or your device passkey. It&apos;s saved securely on this device, with no extension to install.</p>
              <Button variant="dark" icon="proof" loading={busy} className="mt-4 w-full" onClick={() => askReplace("create")}>
                Create wallet with passkey
              </Button>
              <button type="button" onClick={() => askReplace("import")} className="mt-3 cursor-pointer text-[13px] text-ink/65 hover:text-ink">
                Already have a recovery key? Import it
              </button>
            </>
          )}
        </>
      )}

      {step === "import" && (
        <>
          <p className="text-[14px] leading-5 text-muted">Paste a Stellar secret key (starts with S). Coffer protects it with your passkey and saves it securely on this device.</p>
          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (importKey.trim()) importNow();
            }}
          >
            <Field label="Recovery key">
              <input type="password" autoComplete="off" spellCheck={false} value={importKey} onChange={(e) => setImportKey(e.target.value)} placeholder="S…" className={inputCls + " font-mono"} autoFocus />
            </Field>
            <div className="mt-4 flex gap-2">
              <Button variant="dark" icon="proof" loading={busy} disabled={!importKey.trim()} onClick={importNow}>
                Import with passkey
              </Button>
              <Button onClick={() => back()}>Back</Button>
            </div>
          </form>
        </>
      )}

      {step === "new-passcode" && pending && (
        <>
          <p className="text-[14px] leading-5 text-muted">
            {pending.reason === "no-passkeys"
              ? "Passkeys aren't available in this browser, so choose a passcode to protect your wallet on this device."
              : "Your passkey was created. This device also needs a short passcode to protect the wallet. You'll still confirm with your passkey each time you unlock."}
          </p>
          <div className="mt-4 space-y-3">
            <Field label="Choose a passcode" hint={"At least " + MIN_PASSCODE + " characters."}>
              <input type="password" autoComplete="new-password" value={code} onChange={(e) => setCode(e.target.value)} className={inputCls} autoFocus />
            </Field>
            <Field label="Repeat passcode">
              <input type="password" autoComplete="new-password" value={code2} onChange={(e) => setCode2(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <div className="mt-4 flex gap-2">
            <Button variant="dark" icon="lock" loading={busy} disabled={code.length < MIN_PASSCODE} onClick={() => void saveWithPasscode()}>
              Save wallet
            </Button>
            <Button onClick={() => (setPending(null), back())}>Cancel</Button>
          </div>
        </>
      )}

      {step === "unlock-passcode" && (
        <>
          <p className="text-[14px] leading-5 text-muted">Enter the passcode you chose for this wallet.</p>
          <form
            className="mt-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (code) void unlock(code);
            }}
          >
            <Field label="Passcode">
              <input type="password" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} className={inputCls} autoFocus />
            </Field>
            <div className="mt-4 flex gap-2">
              <Button variant="dark" icon="unlock" loading={busy} disabled={!code} onClick={() => void unlock(code)}>
                Unlock
              </Button>
              <Button onClick={() => back()}>Back</Button>
            </div>
          </form>
        </>
      )}

      {step === "replace" && saved && (
        <>
          <StatusNote tone="warn">
            This device already has a passkey wallet ({shortPk(saved.publicKey)}). {replaceThen === "create" ? "Creating a new one" : "Importing a key"} replaces it. If you haven&apos;t backed up its recovery key, you won&apos;t be able to get it back.
          </StatusNote>
          <div className="mt-4 flex gap-2">
            <Button variant="danger" onClick={() => (replaceThen === "create" ? void create() : back("import"))} loading={busy}>
              Replace it
            </Button>
            <Button onClick={() => back()}>Cancel</Button>
          </div>
        </>
      )}

      {step === "created" && fresh && (
        <>
          <div className="flex items-center gap-2 text-[15px] tracking-[-0.02em]">
            <Icon name="check-circle" size={18} className="text-[#05a800]" /> Your passkey wallet is ready
          </div>
          <p className="mt-2 text-[13px] leading-5 text-muted">
            Address <span className="font-mono">{shortPk(fresh.publicKey)}</span>. Saved securely on this device.
          </p>
          <div className="mt-4">
            <StatusNote tone="warn">Back up your recovery key now. If this device loses the wallet, the recovery key is the only way to get it back. Anyone with it can spend your funds.</StatusNote>
          </div>
          {recovery && <div className="mt-3">{shown ? <SecretBox value={recovery} /> : <Button size="sm" icon="key" onClick={() => setShown(true)}>Show recovery key</Button>}</div>}
          <Button variant="dark" className="mt-5 w-full" onClick={onDone}>
            {shown ? "I've saved it, continue" : "Continue"}
          </Button>
        </>
      )}

      {step === "backup" && (
        <>
          <p className="text-[14px] leading-5 text-muted">Your recovery key restores this wallet if you lose this device. Keep it somewhere safe and never share it.</p>
          <div className="mt-4">{shown && recovery ? <SecretBox value={recovery} /> : <Button size="sm" icon="key" disabled={!recovery} onClick={() => setShown(true)}>Show recovery key</Button>}</div>
          <Button className="mt-5" onClick={() => (start === "backup" ? onDone() : back())}>
            Done
          </Button>
        </>
      )}

      {step === "remove" && saved && (
        <>
          <StatusNote tone="warn">Removing the passkey wallet deletes it from this browser. You can only restore it with its recovery key. Continue?</StatusNote>
          <div className="mt-4 flex gap-2">
            <Button
              variant="danger"
              icon="trash"
              onClick={() => {
                removePasskeyWallet();
                if (signer?.kind === "passkey") lockPasskey();
                setSaved(null);
                back();
              }}
            >
              Yes, remove it
            </Button>
            <Button onClick={() => back()}>Cancel</Button>
          </div>
        </>
      )}

      {err && <StatusNote tone="err" className="mt-4">{err}</StatusNote>}
    </div>
  );
}
