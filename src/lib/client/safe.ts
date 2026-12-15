"use client";

/**
 * Coffer Safes in the browser: create (deploy + auditor + key vault), unlock with the Safe's secret key (from an invite link, the cached key, or a legacy Safe password), propose actions,
 * approve, reject and execute. Every chain call goes through Coffer's /api gateway.
 */
import { Buffer } from "buffer";
import { Address, BASE_FEE, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import { H, addressToField, deriveKeys, fromHex, pointToBytes, randomScalar, scalarMul, sep53Payload, toHex32 } from "stellar-confidential-token-sdk";
import { CONTRACTS, DEFAULT_TOKENS, NETWORK, SAFE_WASM_HASH, type TokenInfo } from "@/lib/config";
import { buildSafeExecution, deploySafeOp, ownerBytes, predictSafeAddress, prepareSafeCall } from "@/lib/safe-core";
import { xdr } from "@stellar/stellar-sdk";
import { PrivateAccount, chainClient, type Action, type Phase } from "./engine";
import type { CofferSigner } from "./signers";
import { lockVault, openPreview, sealPreview, unlockVault } from "./vault";

export type SafeRecord = {
  address: string; name: string; threshold: number; owners: string[]; creator: string; auditorId: number; auditorKey: string;
  auditorTx: string | null; createdTx: string | null; createdAt: string; vault?: string;
};
export type ProposalKind = "register" | "send" | "shield" | "unshield" | "merge" | "public-send" | "owners";
export type Proposal = {
  id: string; safe: string; kind: ProposalKind; to: string | null; token: string; sealed: string | null; proposer: string;
  call: { func: string; auth: string; preimage: string; payload: string; expiresAtLedger: number };
  signatures: Record<string, string>; rejections: Record<string, string>; status: "pending" | "executed" | "rejected";
  execHash: string | null; executedBy: string | null; expiresAtLedger: number; createdAt: string; updatedAt: string;
};
export type Preview = { amount?: string; to?: string };
type Secrets = { sk: string; auditor: string };

const toHex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");
const cacheKey = (a: string) => `coffer:safe-keys:${a}`;
const secretKey = (a: string) => `coffer:safe-secret:${a}`;

/** A new random 256-bit Safe secret key, base64url (43 characters). It never leaves the browser except inside an invite link's #fragment. */
export function newSafeSecret(): string {
  const u = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function inviteLink(address: string, secret: string): string {
  return `${window.location.origin}/app/safe/${address}#key=${encodeURIComponent(secret)}`;
}

/** The Safe secret key (or legacy Safe password) cached in this browser. */
export function cachedSafeSecret(address: string): string | null {
  try { return localStorage.getItem(secretKey(address)); } catch { return null; }
}
export function cacheSafeSecret(address: string, secret: string) {
  try { localStorage.setItem(secretKey(address), secret); } catch { /* storage unavailable */ }
}
export function forgetSafeSecret(address: string) {
  try { localStorage.removeItem(secretKey(address)); } catch { /* storage unavailable */ }
}

/** Read `#key=...` from the address bar (invite link). */
export function keyFromHash(): string | null {
  const h = window.location.hash.replace(/^#/, "");
  if (!h) return null;
  const k = new URLSearchParams(h).get("key");
  return k && k.trim() ? k.trim() : null;
}

/** Take the key out of a pasted invite link, or return the text itself (a legacy Safe password). */
export function secretFromInput(input: string): string {
  const t = input.trim();
  const m = /[#&?]key=([^&#\s]+)/.exec(t);
  if (m) { try { return decodeURIComponent(m[1]!); } catch { return m[1]!; } }
  return t;
}

async function api<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error((j as { error?: string }).error ?? `Request failed (${r.status})`);
  return j as T;
}

async function submit(xdrB64: string): Promise<string> {
  const j = await api<{ hash?: string; status?: string }>("/api/tx/submit", { xdr: xdrB64 });
  if (!j.hash) throw new Error("The transaction didn't go through");
  return j.hash;
}

export const rejectMessage = (id: string) => `Coffer: reject Safe proposal ${id}`;

/** An unlocked Safe: its shared confidential keys and auditor key, held in this tab only. */
export class SafeSession {
  private accounts = new Map<string, PrivateAccount>();
  private constructor(
    readonly record: SafeRecord,
    readonly auditorSecret: bigint,
    private skHex: string,
  ) {}

  /** The Safe's private account for one confidential token (the same Safe key, bound to that token). */
  accountFor(token: string = CONTRACTS.token): PrivateAccount {
    let a = this.accounts.get(token);
    if (!a) {
      a = PrivateAccount.open(this.record.address, deriveKeys(fromHex(this.skHex), addressToField(token)), token);
      this.accounts.set(token, a);
    }
    return a;
  }

  /** The cXLM account (kept for callers that only use cXLM). */
  get account(): PrivateAccount {
    return this.accountFor(CONTRACTS.token);
  }

  private static from(record: SafeRecord, s: Secrets) {
    return new SafeSession(record, fromHex(s.auditor), s.sk);
  }

  /** Reuse keys unlocked earlier in this tab. */
  static fromCache(record: SafeRecord): SafeSession | null {
    const c = sessionStorage.getItem(cacheKey(record.address));
    return c ? SafeSession.from(record, JSON.parse(c) as Secrets) : null;
  }

  /** Open with the Safe secret key (or a legacy Safe password). On success the key is cached in this browser. */
  static async unlock(record: SafeRecord, secret: string): Promise<SafeSession> {
    if (!record.vault) throw new Error("This Safe's keys aren't on record.");
    let s: Secrets;
    try {
      s = await unlockVault<Secrets>(record.vault, secret);
    } catch {
      throw new Error("That invite link or password doesn't open this Safe.");
    }
    try { sessionStorage.setItem(cacheKey(record.address), JSON.stringify(s)); } catch { /* ignore */ }
    cacheSafeSecret(record.address, secret);
    return SafeSession.from(record, s);
  }

  /** Open from the key cached in this browser, if there is one and it still works. */
  static async fromStoredSecret(record: SafeRecord): Promise<SafeSession | null> {
    const secret = cachedSafeSecret(record.address);
    if (!secret || !record.vault) return null;
    try {
      return await SafeSession.unlock(record, secret);
    } catch {
      forgetSafeSecret(record.address);
      return null;
    }
  }

  static lock(address: string) {
    sessionStorage.removeItem(cacheKey(address));
  }

  auditorKeyHex(): string {
    return toHex32(this.auditorSecret);
  }

  preview(p: Proposal): Promise<Preview | null> {
    return p.sealed ? openPreview<Preview>(this.skHex, p.sealed) : Promise.resolve(null);
  }

  /** Make the call (and proof), have `signer` sign it as the first approval, and put it in the queue. */
  async propose(a: Action, signer: CofferSigner, onPhase?: (p: Phase) => void, token: string = CONTRACTS.token): Promise<Proposal> {
    const built = await this.accountFor(token).build(a, onPhase);
    const client = chainClient();
    const call = await prepareSafeCall(client.server, NETWORK.passphrase, signer.publicKey, this.record.address, built.contract, built.method, built.args);
    onPhase?.("signing");
    const signature = await signer.signAuthEntry(call.preimage, call.payload);
    onPhase?.("submitting");
    const to = "to" in a ? a.to : null;
    const sealed = "amount" in a ? await sealPreview(this.skHex, { amount: a.amount.toString(), to: to ?? undefined }) : null;
    const p = await api<Proposal>(`/api/safes/${this.record.address}/proposals`, { kind: a.kind, to, sealed, call, proposer: signer.publicKey, signature, token });
    onPhase?.("done");
    return p;
  }

  /** Propose replacing the Safe's co-signers and threshold (update_owners). Current co-signers approve under the current threshold. */
  async proposeOwners(owners: string[], threshold: number, signer: CofferSigner): Promise<Proposal> {
    const client = chainClient();
    const args = [xdr.ScVal.scvVec(owners.map((o) => xdr.ScVal.scvBytes(ownerBytes(o)))), xdr.ScVal.scvU32(threshold)];
    const call = await prepareSafeCall(client.server, NETWORK.passphrase, signer.publicKey, this.record.address, this.record.address, "update_owners", args);
    const signature = await signer.signAuthEntry(call.preimage, call.payload);
    return api<Proposal>(`/api/safes/${this.record.address}/proposals`, { kind: "owners", to: null, sealed: null, call, proposer: signer.publicKey, signature });
  }

  async destroy() {
    await Promise.all([...this.accounts.values()].map((a) => a.destroy()));
  }
}

export async function approveProposal(p: Proposal, signer: CofferSigner): Promise<Proposal> {
  const signature = await signer.signAuthEntry(p.call.preimage, p.call.payload);
  return api<Proposal>(`/api/safes/${p.safe}/proposals/${p.id}`, { action: "approve", owner: signer.publicKey, signature });
}

export async function rejectProposal(p: Proposal, signer: CofferSigner): Promise<Proposal> {
  const msg = rejectMessage(p.id);
  const sig = await signer.signMessage(msg, sep53Payload(new TextEncoder().encode(msg)));
  return api<Proposal>(`/api/safes/${p.safe}/proposals/${p.id}`, { action: "reject", owner: signer.publicKey, signature: toHex(sig) });
}

/** Submit a proposal that has enough approvals. The executor pays the network fee. */
export async function executeProposal(p: Proposal, signer: CofferSigner, onPhase?: (p: Phase) => void): Promise<string> {
  const client = chainClient();
  const sigs = Object.entries(p.signatures).map(([owner, signature]) => ({ owner, signature }));
  const tx = await buildSafeExecution(client.server, NETWORK.passphrase, signer.publicKey, p.call, sigs);
  onPhase?.("signing");
  const signed = await signer.sign(tx.toXDR());
  onPhase?.("submitting");
  const hash = await submit(signed);
  for (let i = 0; i < 5; i++) {
    try {
      await api<Proposal>(`/api/safes/${p.safe}/proposals/${p.id}`, { action: "executed", hash, owner: signer.publicKey });
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  onPhase?.("done");
  return hash;
}

export type CreateStep = "deploy" | "auditor" | "proving" | "approve" | "done";

/**
 * Create a Safe: deploy the M-of-N smart account, lock its new keys with a random Safe secret key, register its own auditor
 * id, then propose (and sign) setting up its private balance.
 */
export async function createSafe(o: {
  signer: CofferSigner; name: string; owners: string[]; threshold: number; secret: string; onStep?: (s: CreateStep) => void;
}): Promise<{ record: SafeRecord; deployTx: string; proposal: Proposal }> {
  const client = chainClient();
  const salt = new Uint8Array(32);
  crypto.getRandomValues(salt);
  const saltBuf = Buffer.from(salt);
  const address = predictSafeAddress(o.signer.publicKey, saltBuf, NETWORK.passphrase);
  o.onStep?.("deploy");
  const acct = await client.server.getAccount(o.signer.publicKey);
  const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
    .addOperation(deploySafeOp(o.signer.publicKey, SAFE_WASM_HASH, o.name, o.owners, o.threshold, saltBuf))
    .setTimeout(180)
    .build();
  const prepared = await client.server.prepareTransaction(tx);
  const deployTx = await submit(await o.signer.sign(prepared.toXDR()));

  o.onStep?.("auditor");
  const sk = deriveKeys(randomScalar(), addressToField(CONTRACTS.token)).sk;
  const k = randomScalar();
  const secrets: Secrets = { sk: toHex32(sk), auditor: toHex32(k) };
  const vault = await lockVault(secrets, o.secret);
  const record = await api<SafeRecord>("/api/safes", { address, auditorKey: toHex(pointToBytes(scalarMul(k, H))), vault, createdTx: deployTx, creator: o.signer.publicKey });
  sessionStorage.setItem(cacheKey(address), JSON.stringify(secrets));
  cacheSafeSecret(address, o.secret);
  const session = SafeSession.fromCache({ ...record, vault })!;
  const proposal = await session.propose({ kind: "register", auditorId: record.auditorId }, o.signer, (p) => o.onStep?.(p === "proving" ? "proving" : p === "signing" ? "approve" : "approve"));
  await session.destroy();
  o.onStep?.("done");
  return { record, deployTx, proposal };
}

/** Send XLM from your wallet to a Safe's public balance (the Safe needs no approvals to receive). */
export async function fundSafePublic(signer: CofferSigner, safe: string, amount: bigint, onPhase?: (p: Phase) => void, token: TokenInfo = DEFAULT_TOKENS[0]!): Promise<string> {
  const client = chainClient();
  const r = await client.invoke(token.underlying, "transfer", [new Address(signer.publicKey).toScVal(), new Address(safe).toScVal(), nativeToScVal(amount, { type: "i128" })], {
    publicKey: signer.publicKey,
    async sign(x) {
      onPhase?.("signing");
      const s = await signer.sign(x);
      onPhase?.("submitting");
      return s;
    },
  });
  onPhase?.("done");
  return r.hash;
}

/** Shield XLM from your wallet straight into a Safe's private balance (pending until the Safe merges). */
export async function shieldIntoSafe(signer: CofferSigner, safe: string, amount: bigint, onPhase?: (p: Phase) => void, token: TokenInfo = DEFAULT_TOKENS[0]!): Promise<string> {
  const client = chainClient(token.contract);
  const r = await client.invoke(token.contract, "deposit", [new Address(signer.publicKey).toScVal(), new Address(safe).toScVal(), nativeToScVal(amount, { type: "i128" })], {
    publicKey: signer.publicKey,
    async sign(x) {
      onPhase?.("signing");
      const s = await signer.sign(x);
      onPhase?.("submitting");
      return s;
    },
  });
  onPhase?.("done");
  return r.hash;
}
