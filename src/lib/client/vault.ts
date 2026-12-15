/**
 * Password locking for a Safe's shared keys, and sealing of proposal previews. WebCrypto only (works in the browser
 * and in Node), no local imports. The server stores only the locked result.
 */
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const ITERATIONS = 600_000;

async function passwordKey(password: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations: ITERATIONS }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export async function lockVault(data: unknown, password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await passwordKey(password, salt);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(data))));
  return JSON.stringify({ v: 1, kdf: "PBKDF2-SHA256", iterations: ITERATIONS, salt: b64(salt), iv: b64(iv), ct: b64(ct) });
}

export async function unlockVault<T>(vault: string, password: string): Promise<T> {
  const v = JSON.parse(vault) as { salt: string; iv: string; ct: string };
  const key = await passwordKey(password, unb64(v.salt));
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(v.iv) as BufferSource }, key, unb64(v.ct) as BufferSource);
    return JSON.parse(dec.decode(pt)) as T;
  } catch {
    throw new Error("That password doesn't open this Safe.");
  }
}

/** Symmetric key for proposal previews, derived from the Safe's private key: only co-signers can read previews. */
async function previewKey(skHex: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`coffer-preview:${skHex}`));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function sealPreview(skHex: string, data: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await previewKey(skHex), enc.encode(JSON.stringify(data))));
  return `${b64(iv)}.${b64(ct)}`;
}

export async function openPreview<T>(skHex: string, sealed: string): Promise<T | null> {
  try {
    const [iv, ct] = sealed.split(".");
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv!) as BufferSource }, await previewKey(skHex), unb64(ct!) as BufferSource);
    return JSON.parse(dec.decode(pt)) as T;
  } catch {
    return null;
  }
}
