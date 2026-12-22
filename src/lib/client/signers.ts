"use client";

import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORK } from "@/lib/config";

/** A connected Stellar account that can sign transactions and SEP-53 messages. */
export interface CofferSigner {
  kind: "varial" | "burner" | "passkey";
  publicKey: string;
  sign(txXdrBase64: string): Promise<string>;
  /** Raw ed25519 signature over the SEP-53 payload of `message`. */
  signMessage(message: string, payload: Uint8Array): Promise<Uint8Array>;
  /** Raw ed25519 signature (hex) over a Soroban authorization payload: sha256 of `preimageB64`, which equals `payloadHex`. */
  signAuthEntry(preimageB64: string, payloadHex: string): Promise<string>;
}

const hexToBytes = (h: string) => Uint8Array.from(h.match(/../g)!.map((b) => parseInt(b, 16)));
const toHex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");
function decodeSig(s: unknown): Uint8Array {
  if (typeof s === "string") return /^[0-9a-f]{128}$/i.test(s) ? hexToBytes(s) : Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  if (s instanceof Uint8Array) return new Uint8Array(s);
  if (s && typeof s === "object" && Array.isArray((s as { data?: unknown }).data)) return Uint8Array.from((s as { data: number[] }).data);
  throw new Error("Your wallet returned no signature");
}

const BURNER_KEY = "coffer:burner";

export function hasBurner(): boolean {
  try {
    return !!localStorage.getItem(BURNER_KEY);
  } catch {
    return false;
  }
}

/** A Testnet-only key kept in this browser, for trying Coffer without a wallet extension. */
export function burnerSigner(create = false): CofferSigner | null {
  let secret = localStorage.getItem(BURNER_KEY);
  if (!secret) {
    if (!create) return null;
    secret = Keypair.random().secret();
    localStorage.setItem(BURNER_KEY, secret);
  }
  const kp = Keypair.fromSecret(secret);
  return {
    kind: "burner",
    publicKey: kp.publicKey(),
    async sign(x) {
      const tx = TransactionBuilder.fromXDR(x, NETWORK.passphrase);
      tx.sign(kp);
      return tx.toXDR();
    },
    async signMessage(_m, payload) {
      return new Uint8Array(kp.sign(payload as Buffer));
    },
    async signAuthEntry(_p, payloadHex) {
      return toHex(new Uint8Array(kp.sign(Buffer.from(payloadHex, "hex"))));
    },
  };
}

export function burnerSecret(): string | null {
  return localStorage.getItem(BURNER_KEY);
}
export function forgetBurner() {
  localStorage.removeItem(BURNER_KEY);
}

export async function varialInstalled(): Promise<boolean> {
  const { isConnected } = await import("@stellar/varial-sdk");
  try {
    return (await isConnected()).isConnected;
  } catch {
    return false;
  }
}

/** Connect Varial Wallet. `silent` only reuses an already-approved connection. */
export async function varialSigner(silent = false): Promise<CofferSigner | null> {
  const f = await import("@stellar/varial-sdk");
  if (!(await f.isConnected()).isConnected) {
    if (silent) return null;
    throw new Error("Varial Wallet isn't installed in this browser. Install it, or use a test key instead.");
  }
  let address: string;
  if (silent) {
    if (!(await f.isAllowed()).isAllowed) return null;
    const a = await f.getAddress();
    if (a.error || !a.address) return null;
    address = a.address;
  } else {
    const access = await f.requestAccess();
    if (access.error) throw new Error(typeof access.error === "string" ? access.error : (access.error.message ?? "Varial Wallet didn't connect"));
    address = access.address;
  }
  const net = await f.getNetworkDetails().catch(() => null);
  if (net && net.networkPassphrase && net.networkPassphrase !== NETWORK.passphrase && !silent) {
    throw new Error("Switch Varial Wallet to Testnet, then connect again.");
  }
  return {
    kind: "varial",
    publicKey: address,
    async sign(x) {
      const r = await f.signTransaction(x, { networkPassphrase: NETWORK.passphrase, address });
      if (r.error) throw new Error(typeof r.error === "string" ? r.error : (r.error.message ?? "Signing was cancelled"));
      return r.signedTxXdr;
    },
    async signMessage(message) {
      const r = await f.signMessage(message, { networkPassphrase: NETWORK.passphrase, address });
      if (r.error) throw new Error(typeof r.error === "string" ? r.error : (r.error.message ?? "Signing was cancelled"));
      return decodeSig(r.signedMessage);
    },
    async signAuthEntry(preimageB64, payloadHex) {
      const r = await f.signAuthEntry(preimageB64, { networkPassphrase: NETWORK.passphrase, address });
      if (r.error) throw new Error(typeof r.error === "string" ? r.error : (r.error.message ?? "Signing was cancelled"));
      const sig = decodeSig(r.signedAuthEntry);
      if (!Keypair.fromPublicKey(address).verify(Buffer.from(payloadHex, "hex"), Buffer.from(sig))) throw new Error("Varial Wallet's approval didn't match this proposal.");
      return toHex(sig);
    },
  };
}
