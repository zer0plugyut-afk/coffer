import { Keypair, StrKey, TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORK } from "@/lib/config";
import type { CofferSigner } from "./signers";
import {
  PasskeyCancelled,
  assertPasskey,
  loadVault,
  openVault,
  registerPasskey,
  removeVault,
  saveVault,
  sealVault,
  webAuthnAvailable,
  type PasskeyVault,
} from "./passkey-crypto";

export { hasPasskeyWallet, loadVault, webAuthnAvailable, PasskeyCancelled } from "./passkey-crypto";
export type { PasskeyVault } from "./passkey-crypto";

const toHex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");

/** Decrypted secrets, held only while the wallet is unlocked. */
const secrets = new WeakMap<CofferSigner, { secret: string | null }>();

export interface PasskeySigner extends CofferSigner {
  kind: "passkey";
}

function makeSigner(secret: string): PasskeySigner {
  let kp: Keypair | null = Keypair.fromSecret(secret);
  const holder = { secret: secret as string | null };
  const live = () => {
    if (!kp) throw new Error("Your passkey wallet is locked. Unlock it again to continue.");
    return kp;
  };
  const signer: PasskeySigner = {
    kind: "passkey",
    publicKey: kp.publicKey(),
    async sign(x) {
      const tx = TransactionBuilder.fromXDR(x, NETWORK.passphrase);
      tx.sign(live());
      return tx.toXDR();
    },
    async signMessage(_m, payload) {
      return new Uint8Array(live().sign(payload as Buffer));
    },
    async signAuthEntry(_p, payloadHex) {
      return toHex(new Uint8Array(live().sign(Buffer.from(payloadHex, "hex"))));
    },
  };
  secrets.set(signer, holder);
  // Keep a handle so lock() can drop the keypair too.
  holders.set(signer, () => {
    kp = null;
    holder.secret = null;
  });
  return signer;
}
const holders = new WeakMap<CofferSigner, () => void>();

/** Wipe the decrypted secret from memory. */
export function lockPasskeySigner(signer: CofferSigner | null) {
  if (signer) holders.get(signer)?.();
}

/** The recovery secret of an unlocked passkey wallet. */
export function passkeyRecoverySecret(signer: CofferSigner | null): string | null {
  return signer ? (secrets.get(signer)?.secret ?? null) : null;
}

/** Forget the derived private-balance keys cached for this tab. */
export function clearPasskeySessionKeys(address: string) {
  try {
    const drop: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith("coffer:sk:") && k.endsWith(":" + address)) drop.push(k);
    }
    for (const k of drop) sessionStorage.removeItem(k);
  } catch {}
}

export function normalizeSecret(input: string): string {
  const s = input.trim().toUpperCase();
  if (!StrKey.isValidEd25519SecretSeed(s)) throw new Error("That doesn't look like a Stellar secret key. It should start with S and be 56 characters long.");
  return s;
}

/** A wallet waiting for its passcode because the passkey can't protect it on its own here. */
export interface PendingPasskey {
  secret: string;
  publicKey: string;
  credentialId: string | null;
  /** Why a passcode is needed. */
  reason: "no-passkey-secret" | "no-passkeys";
}

export type CreateOutcome = { status: "done"; signer: PasskeySigner; vault: PasskeyVault } | { status: "needs-passcode"; pending: PendingPasskey };

/**
 * Create (or import) a passkey wallet. Registers a passkey and, when it can provide a secret, encrypts the wallet
 * with it. Otherwise returns a pending wallet that finishCreateWithPasscode seals with a passcode.
 */
export async function createPasskeyWallet(importSecret?: string): Promise<CreateOutcome> {
  const kp = importSecret ? Keypair.fromSecret(normalizeSecret(importSecret)) : Keypair.random();
  const secret = kp.secret();
  const publicKey = kp.publicKey();
  const reg = await registerPasskey(publicKey);
  if (reg?.prfOutput) {
    const vault = await sealAndSave({ secret, publicKey, credentialId: reg.credentialId, mode: "prf", prfOutput: reg.prfOutput });
    return { status: "done", signer: makeSigner(secret), vault };
  }
  return {
    status: "needs-passcode",
    pending: { secret, publicKey, credentialId: reg?.credentialId ?? null, reason: reg ? "no-passkey-secret" : "no-passkeys" },
  };
}

async function sealAndSave(opts: Parameters<typeof sealVault>[0]) {
  const vault = await sealVault(opts);
  saveVault(vault);
  return vault;
}

export const MIN_PASSCODE = 6;

export async function finishCreateWithPasscode(pending: PendingPasskey, passcode: string): Promise<{ signer: PasskeySigner; vault: PasskeyVault }> {
  if (passcode.length < MIN_PASSCODE) throw new Error("Use a passcode with at least " + MIN_PASSCODE + " characters.");
  const vault = await sealAndSave({ secret: pending.secret, publicKey: pending.publicKey, credentialId: pending.credentialId, mode: "passcode", passcode });
  return { signer: makeSigner(pending.secret), vault };
}

export type UnlockOutcome = { status: "done"; signer: PasskeySigner } | { status: "needs-passcode"; vault: PasskeyVault };

/**
 * Unlock the saved wallet. PRF wallets decrypt with the passkey alone. Passcode wallets ask for the passkey first
 * (when one is registered) and then need the passcode.
 */
export async function unlockPasskeyWallet(passcode?: string): Promise<UnlockOutcome> {
  const vault = loadVault();
  if (!vault) throw new Error("There's no passkey wallet saved in this browser.");
  if (vault.mode === "prf") {
    const { prfOutput } = await assertPasskey(vault.credentialId, true);
    if (!prfOutput) throw new Error("This device didn't return the passkey secret needed to unlock. Try the device or browser you created the wallet with.");
    return { status: "done", signer: makeSigner(await openVault(vault, { prfOutput })) };
  }
  if (passcode === undefined) {
    if (vault.credentialId) await assertPasskey(vault.credentialId, false);
    return { status: "needs-passcode", vault };
  }
  return { status: "done", signer: makeSigner(await openVault(vault, { passcode })) };
}

/** Remove the saved passkey wallet from this browser. */
export function removePasskeyWallet() {
  const v = loadVault();
  removeVault();
  if (v) clearPasskeySessionKeys(v.publicKey);
}

export { webAuthnAvailable as passkeysSupported };
