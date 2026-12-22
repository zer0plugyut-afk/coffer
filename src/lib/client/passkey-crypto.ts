/**
 * Passkey-protected Stellar wallet, kept encrypted in this browser.
 *
 * A normal Stellar keypair is generated (or imported) and encrypted with AES-256-GCM. The encryption key comes from
 * the passkey's PRF output (HKDF-SHA256) when the authenticator supports it, or from a short unlock passcode
 * (PBKDF2-SHA256) otherwise. In passcode mode, unlocking still asks for the passkey first when one was registered.
 * Only the encrypted vault is stored; the decrypted secret lives in memory for the session.
 */

export const PASSKEY_STORE_KEY = "coffer:passkey";
const PRF_SALT_TEXT = "coffer.passkey.wallet.v1";
const PBKDF2_ITERATIONS = 600_000;

export type PasskeyMode = "prf" | "passcode";

export interface PasskeyVault {
  v: 1;
  mode: PasskeyMode;
  /** base64url credential id, or null when passkeys aren't available and only a passcode protects the wallet. */
  credentialId: string | null;
  /** Stellar public key (G...). */
  publicKey: string;
  /** base64 HKDF salt (prf) or PBKDF2 salt (passcode). */
  salt: string;
  iterations?: number;
  iv: string;
  ciphertext: string;
  createdAt: number;
}

/* ───────────── encoding ───────────── */

export function toB64(u: ArrayBuffer | Uint8Array): string {
  const b = u instanceof Uint8Array ? u : new Uint8Array(u);
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}
export function fromB64(s: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
export function toB64Url(u: ArrayBuffer | Uint8Array): string {
  return toB64(u).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function fromB64Url(s: string): Uint8Array<ArrayBuffer> {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  return fromB64(t + "=".repeat((4 - (t.length % 4)) % 4));
}

const utf8 = (s: string) => new TextEncoder().encode(s);

/* ───────────── key derivation ───────────── */

export async function keyFromPrf(prfOutput: Uint8Array, salt: Uint8Array): Promise<CryptoKey> {
  if (prfOutput.length < 32) throw new Error("The passkey returned an incomplete secret.");
  const base = await crypto.subtle.importKey("raw", prfOutput as BufferSource, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: utf8("coffer-passkey-aes-gcm") as BufferSource },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function keyFromPasscode(passcode: string, salt: Uint8Array, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", utf8(passcode.normalize("NFKC")) as BufferSource, "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/* ───────────── encrypt / decrypt ───────────── */

export async function encryptWithKey(key: CryptoKey, secret: string, aad: string): Promise<{ iv: string; ciphertext: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(aad) as BufferSource }, key, utf8(secret) as BufferSource);
  return { iv: toB64(iv), ciphertext: toB64(ct) };
}

export async function decryptWithKey(key: CryptoKey, iv: string, ciphertext: string, aad: string): Promise<string> {
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(iv) as BufferSource, additionalData: utf8(aad) as BufferSource }, key, fromB64(ciphertext) as BufferSource);
    return new TextDecoder().decode(pt);
  } catch {
    throw new Error("Couldn't unlock this wallet. The passcode may be wrong, or the saved wallet was changed.");
  }
}

const aadFor = (publicKey: string, mode: PasskeyMode) => "coffer:passkey:v1:" + mode + ":" + publicKey;

export async function sealVault(opts: {
  secret: string;
  publicKey: string;
  credentialId: string | null;
  mode: PasskeyMode;
  prfOutput?: Uint8Array;
  passcode?: string;
}): Promise<PasskeyVault> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  let key: CryptoKey;
  if (opts.mode === "prf") {
    if (!opts.prfOutput) throw new Error("Missing passkey secret.");
    key = await keyFromPrf(opts.prfOutput, salt);
  } else {
    if (!opts.passcode) throw new Error("Missing passcode.");
    key = await keyFromPasscode(opts.passcode, salt);
  }
  const { iv, ciphertext } = await encryptWithKey(key, opts.secret, aadFor(opts.publicKey, opts.mode));
  return {
    v: 1,
    mode: opts.mode,
    credentialId: opts.credentialId,
    publicKey: opts.publicKey,
    salt: toB64(salt),
    ...(opts.mode === "passcode" ? { iterations: PBKDF2_ITERATIONS } : {}),
    iv,
    ciphertext,
    createdAt: Date.now(),
  };
}

export async function openVault(vault: PasskeyVault, unlock: { prfOutput?: Uint8Array; passcode?: string }): Promise<string> {
  const salt = fromB64(vault.salt);
  let key: CryptoKey;
  if (vault.mode === "prf") {
    if (!unlock.prfOutput) throw new Error("Missing passkey secret.");
    key = await keyFromPrf(unlock.prfOutput, salt);
  } else {
    if (unlock.passcode === undefined) throw new Error("Missing passcode.");
    key = await keyFromPasscode(unlock.passcode, salt, vault.iterations ?? PBKDF2_ITERATIONS);
  }
  return decryptWithKey(key, vault.iv, vault.ciphertext, aadFor(vault.publicKey, vault.mode));
}

/* ───────────── storage ───────────── */

export function loadVault(): PasskeyVault | null {
  try {
    const raw = localStorage.getItem(PASSKEY_STORE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as PasskeyVault;
    if (v && v.v === 1 && (v.mode === "prf" || v.mode === "passcode") && v.publicKey && v.ciphertext && v.iv && v.salt) return v;
    return null;
  } catch {
    return null;
  }
}
export function saveVault(v: PasskeyVault) {
  localStorage.setItem(PASSKEY_STORE_KEY, JSON.stringify(v));
}
export function removeVault() {
  try {
    localStorage.removeItem(PASSKEY_STORE_KEY);
  } catch {}
}
export function hasPasskeyWallet(): boolean {
  return !!loadVault();
}

/* ───────────── WebAuthn ───────────── */

type PrfResults = { prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } } };

export function webAuthnAvailable(): boolean {
  return typeof window !== "undefined" && !!window.PublicKeyCredential && !!navigator.credentials;
}

function cancelled(e: unknown): boolean {
  return e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError");
}

export class PasskeyCancelled extends Error {
  constructor() {
    super("The passkey request was cancelled.");
  }
}

async function prfSalt(): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(PRF_SALT_TEXT) as BufferSource));
}

/** Register a new passkey. Returns null when passkeys can't be used here. */
export async function registerPasskey(publicKey: string): Promise<{ credentialId: string; prfOutput: Uint8Array | null } | null> {
  if (!webAuthnAvailable()) return null;
  const salt = await prfSalt();
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: "Coffer", id: location.hostname },
        user: { id: utf8(publicKey.slice(0, 32)), name: "Coffer wallet " + publicKey.slice(0, 6), displayName: "Coffer wallet" },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
        timeout: 120_000,
        attestation: "none",
        extensions: { prf: {} } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    if (cancelled(e)) throw new PasskeyCancelled();
    return null;
  }
  if (!cred) return null;
  const credentialId = toB64Url(cred.rawId);
  const ext = cred.getClientExtensionResults() as PrfResults;
  let prfOutput: Uint8Array | null = ext.prf?.results?.first ? new Uint8Array(ext.prf.results.first) : null;
  if (!prfOutput && ext.prf?.enabled) {
    // Most authenticators only return PRF output on an assertion, so ask once more.
    try {
      prfOutput = (await assertPasskey(credentialId, true)).prfOutput;
    } catch (e) {
      if (e instanceof PasskeyCancelled) throw e;
    }
  }
  return { credentialId, prfOutput: prfOutput && prfOutput.length >= 32 ? prfOutput : null };
}

/** Ask for the saved passkey. With prf, also evaluates the PRF secret. */
export async function assertPasskey(credentialId: string | null, prf: boolean): Promise<{ prfOutput: Uint8Array | null }> {
  if (!webAuthnAvailable()) throw new Error("Passkeys aren't available in this browser.");
  let cred: PublicKeyCredential | null;
  try {
    cred = (await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rpId: location.hostname,
        ...(credentialId ? { allowCredentials: [{ type: "public-key" as const, id: fromB64Url(credentialId) }] } : {}),
        userVerification: "required",
        timeout: 120_000,
        ...(prf ? { extensions: { prf: { eval: { first: await prfSalt() } } } as AuthenticationExtensionsClientInputs } : {}),
      },
    })) as PublicKeyCredential | null;
  } catch (e) {
    if (cancelled(e)) throw new PasskeyCancelled();
    throw new Error("The passkey couldn't be used. Try again.");
  }
  if (!cred) throw new Error("The passkey couldn't be used. Try again.");
  const ext = cred.getClientExtensionResults() as PrfResults;
  const out = ext.prf?.results?.first ? new Uint8Array(ext.prf.results.first) : null;
  return { prfOutput: out && out.length >= 32 ? out : null };
}
