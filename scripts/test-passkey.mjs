// Unit tests for the passkey wallet crypto, storage and fallback helpers.
// Run: node --experimental-strip-types scripts/test-passkey.mjs
import { register } from "node:module";

// Resolve the "@/..." alias and extensionless .ts imports the way Next.js does.
const SRC = new URL("../src/", import.meta.url).href;
const hooks = [
  'import { existsSync } from "node:fs";',
  'import { fileURLToPath } from "node:url";',
  "const SRC = " + JSON.stringify(SRC) + ";",
  "export async function resolve(spec, ctx, next) {",
  '  let s = spec;',
  '  if (s.startsWith("@/")) s = new URL(s.slice(2), SRC).href;',
  "  try { return await next(s, ctx); } catch (e) {",
  '    if ((s.startsWith(".") || s.startsWith("file:")) && ctx.parentURL) {',
  "      const base = new URL(s, ctx.parentURL);",
  '      for (const ext of [".ts", ".tsx"]) if (existsSync(fileURLToPath(base.href + ext))) return next(base.href + ext, ctx);',
  "    }",
  "    throw e;",
  "  }",
  "}",
  "export async function load(url, ctx, next) {",
  '  if (url.endsWith(".json")) return next(url, { ...ctx, importAttributes: { type: "json" } });',
  "  return next(url, ctx);",
  "}",
].join("\n");
register("data:text/javascript," + encodeURIComponent(hooks));

import assert from "node:assert/strict";
import { Keypair } from "@stellar/stellar-sdk";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const C = await import("../src/lib/client/passkey-crypto.ts");
const W = await import("../src/lib/client/passkey-wallet.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log("ok  " + name);
}

const kp = Keypair.random();
const secret = kp.secret();
const pub = kp.publicKey();
const prf = crypto.getRandomValues(new Uint8Array(32));

await test("PRF mode: seal and open returns the same secret", async () => {
  const v = await C.sealVault({ secret, publicKey: pub, credentialId: "abc", mode: "prf", prfOutput: prf });
  assert.equal(v.mode, "prf");
  assert.notEqual(v.ciphertext, secret);
  assert.ok(!JSON.stringify(v).includes(secret));
  assert.equal(await C.openVault(v, { prfOutput: prf }), secret);
});

await test("PRF mode: a different PRF output cannot decrypt", async () => {
  const v = await C.sealVault({ secret, publicKey: pub, credentialId: "abc", mode: "prf", prfOutput: prf });
  await assert.rejects(C.openVault(v, { prfOutput: crypto.getRandomValues(new Uint8Array(32)) }));
});

await test("PRF mode: tampered ciphertext is rejected", async () => {
  const v = await C.sealVault({ secret, publicKey: pub, credentialId: "abc", mode: "prf", prfOutput: prf });
  const ct = C.fromB64(v.ciphertext);
  ct[0] ^= 1;
  await assert.rejects(C.openVault({ ...v, ciphertext: C.toB64(ct) }, { prfOutput: prf }));
});

await test("PRF mode: ciphertext bound to the public key (AAD)", async () => {
  const v = await C.sealVault({ secret, publicKey: pub, credentialId: "abc", mode: "prf", prfOutput: prf });
  await assert.rejects(C.openVault({ ...v, publicKey: Keypair.random().publicKey() }, { prfOutput: prf }));
});

await test("PRF mode: short PRF output is refused", async () => {
  await assert.rejects(C.sealVault({ secret, publicKey: pub, credentialId: "abc", mode: "prf", prfOutput: new Uint8Array(16) }));
});

await test("each seal uses a fresh IV and salt", async () => {
  const a = await C.sealVault({ secret, publicKey: pub, credentialId: "abc", mode: "prf", prfOutput: prf });
  const b = await C.sealVault({ secret, publicKey: pub, credentialId: "abc", mode: "prf", prfOutput: prf });
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.ciphertext, b.ciphertext);
});

await test("passcode fallback: seal and open with the right passcode only", async () => {
  const v = await C.sealVault({ secret, publicKey: pub, credentialId: null, mode: "passcode", passcode: "correct horse" });
  assert.equal(v.iterations, 600000);
  assert.equal(await C.openVault(v, { passcode: "correct horse" }), secret);
  await assert.rejects(C.openVault(v, { passcode: "wrong horse" }), /passcode may be wrong/);
});

await test("base64url round trip", async () => {
  const b = crypto.getRandomValues(new Uint8Array(37));
  assert.deepEqual(C.fromB64Url(C.toB64Url(b)), b);
  assert.ok(!/[+/=]/.test(C.toB64Url(b)));
});

await test("storage: save, load, remove", async () => {
  assert.equal(C.hasPasskeyWallet(), false);
  const v = await C.sealVault({ secret, publicKey: pub, credentialId: "abc", mode: "prf", prfOutput: prf });
  C.saveVault(v);
  assert.equal(C.hasPasskeyWallet(), true);
  assert.deepEqual(C.loadVault(), v);
  assert.ok(!store.get(C.PASSKEY_STORE_KEY).includes(secret));
  C.removeVault();
  assert.equal(C.hasPasskeyWallet(), false);
  store.set(C.PASSKEY_STORE_KEY, "{not json");
  assert.equal(C.loadVault(), null);
  store.clear();
});

await test("import: secret validation", async () => {
  assert.equal(W.normalizeSecret("  " + secret.toLowerCase() + " "), secret);
  assert.throws(() => W.normalizeSecret(pub), /secret key/);
  assert.throws(() => W.normalizeSecret("S123"), /secret key/);
});

await test("create without WebAuthn falls back to a passcode, then unlocks", async () => {
  const r = await W.createPasskeyWallet();
  assert.equal(r.status, "needs-passcode");
  assert.equal(r.pending.reason, "no-passkeys");
  assert.equal(r.pending.credentialId, null);
  await assert.rejects(W.finishCreateWithPasscode(r.pending, "123"), /at least 6/);
  const { signer } = await W.finishCreateWithPasscode(r.pending, "open sesame");
  assert.equal(signer.kind, "passkey");
  assert.equal(signer.publicKey, r.pending.publicKey);
  assert.equal(C.loadVault().mode, "passcode");
  assert.ok(!store.get(C.PASSKEY_STORE_KEY).includes(r.pending.secret));
  assert.equal(W.passkeyRecoverySecret(signer), r.pending.secret);

  const u = await W.unlockPasskeyWallet();
  assert.equal(u.status, "needs-passcode");
  await assert.rejects(W.unlockPasskeyWallet("nope nope"));
  const ok = await W.unlockPasskeyWallet("open sesame");
  assert.equal(ok.status, "done");
  assert.equal(ok.signer.publicKey, signer.publicKey);
  assert.equal(W.passkeyRecoverySecret(ok.signer), r.pending.secret);

  // signs like a local G... key
  const msg = new TextEncoder().encode("hello");
  const sig = await ok.signer.signMessage("hello", msg);
  assert.ok(Keypair.fromPublicKey(signer.publicKey).verify(Buffer.from(msg), Buffer.from(sig)));

  // lock wipes memory
  W.lockPasskeySigner(ok.signer);
  assert.equal(W.passkeyRecoverySecret(ok.signer), null);
  await assert.rejects(ok.signer.signMessage("hello", msg), /locked/);
  W.removePasskeyWallet();
});

await test("import keeps the imported account", async () => {
  const r = await W.createPasskeyWallet(secret);
  assert.equal(r.status, "needs-passcode");
  const { signer } = await W.finishCreateWithPasscode(r.pending, "passcode1");
  assert.equal(signer.publicKey, pub);
  const ok = await W.unlockPasskeyWallet("passcode1");
  assert.equal(ok.signer.publicKey, pub);
  W.removePasskeyWallet();
});

await test("PRF wallet unlocks with a mocked passkey assertion", async () => {
  // Mock WebAuthn: creation reports PRF enabled, assertion returns the PRF output.
  const rawId = crypto.getRandomValues(new Uint8Array(16)).buffer;
  globalThis.window = { PublicKeyCredential: function () {} };
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      credentials: {
        create: async () => ({ rawId, getClientExtensionResults: () => ({ prf: { enabled: true } }) }),
        get: async (opts) => {
          assert.ok(opts.publicKey.extensions.prf.eval.first.length === 32);
          return { rawId, getClientExtensionResults: () => ({ prf: { results: { first: prf.buffer.slice(0) } } }) };
        },
      },
    },
  });
  globalThis.location = { hostname: "coffer.up.railway.app" };
  const r = await W.createPasskeyWallet(secret);
  assert.equal(r.status, "done");
  assert.equal(r.vault.mode, "prf");
  assert.ok(r.vault.credentialId);
  const u = await W.unlockPasskeyWallet();
  assert.equal(u.status, "done");
  assert.equal(u.signer.publicKey, pub);
  assert.equal(W.passkeyRecoverySecret(u.signer), secret);
  W.removePasskeyWallet();
});

await test("passkey without PRF asks for a passcode and still checks the passkey on unlock", async () => {
  const rawId = crypto.getRandomValues(new Uint8Array(16)).buffer;
  let assertions = 0;
  navigator.credentials.create = async () => ({ rawId, getClientExtensionResults: () => ({}) });
  navigator.credentials.get = async () => (assertions++, { rawId, getClientExtensionResults: () => ({}) });
  const r = await W.createPasskeyWallet();
  assert.equal(r.status, "needs-passcode");
  assert.equal(r.pending.reason, "no-passkey-secret");
  assert.ok(r.pending.credentialId);
  await W.finishCreateWithPasscode(r.pending, "passcode2");
  const u = await W.unlockPasskeyWallet();
  assert.equal(u.status, "needs-passcode");
  assert.equal(assertions, 1);
  const ok = await W.unlockPasskeyWallet("passcode2");
  assert.equal(ok.signer.publicKey, r.pending.publicKey);
  W.removePasskeyWallet();
});

await test("cancelled passkey request is reported as cancelled", async () => {
  navigator.credentials.create = async () => {
    throw new DOMException("cancelled", "NotAllowedError");
  };
  await assert.rejects(W.createPasskeyWallet(), (e) => e instanceof C.PasskeyCancelled);
});

console.log("\n" + passed + " tests passed");
