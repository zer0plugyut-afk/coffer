"use client";

/**
 * Selective disclosure in Coffer:
 *   1. The person who wants proof makes a one-time request (their public key + a fresh nonce). Coffer keeps the
 *      secret half in their browser.
 *   2. The sender or recipient of a private transfer answers it with a proof made in their browser.
 *   3. The requester checks the proof against the transfer on Stellar Testnet (read through Coffer's gateway).
 */
import {
  DisclosureVerifyError, fromHex, generateRecipientKeys, newDisclosureRequest, proverFromArtifact, recipientKeysFromSecret, toHex32, verifyDisclosure,
  type DisclosureBundle, type DisclosureRequest, type VerifiedDisclosure,
} from "stellar-confidential-token-sdk";
import discloseRecipientCircuit from "stellar-confidential-token-sdk/circuits/disclosure/disclose_recipient.json";
import discloseRecipientVk from "stellar-confidential-token-sdk/circuits/disclosure/disclose_recipient.vk.json";
import discloseSenderCircuit from "stellar-confidential-token-sdk/circuits/disclosure/disclose_sender.json";
import discloseSenderVk from "stellar-confidential-token-sdk/circuits/disclosure/disclose_sender.vk.json";
import { xdr } from "@stellar/stellar-sdk";
import { CONTRACTS, isCofferToken } from "@/lib/config";
import { ensureBrowserProver } from "./bb-loader";
import { chainClient } from "./engine";

export type RequestCode = { type: "coffer-proof-request"; network: "testnet"; token: string; request: DisclosureRequest };
export type ProofFile = {
  type: "coffer-proof"; network: "testnet"; token: string; role: "sender" | "recipient"; request: DisclosureRequest; bundle: DisclosureBundle;
  /** Present on proofs shared as a link: the secret half of the request the sharer made, so anyone with the link can check it. */
  receiptKey?: string;
};
/** The transfer as Coffer copied it from Stellar, for checking proofs older than Stellar RPC keeps. */
export type EventCopy = { id: string; ledger: number; txHash: string; topic: string[]; value: string };
type StoredRequest = { nu: string; rR: string; createdAt: string; usedAt?: string; label?: string };

const KEY = "coffer:proof-requests";
const load = (): StoredRequest[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as StoredRequest[];
  } catch {
    return [];
  }
};
const store = (x: StoredRequest[]) => localStorage.setItem(KEY, JSON.stringify(x.slice(0, 50)));

export function listRequests(): StoredRequest[] {
  return load();
}

/** Make a one-time proof request. Its secret half stays in this browser. */
export function createRequest(label?: string): RequestCode {
  const keys = generateRecipientKeys();
  const request = newDisclosureRequest(keys);
  store([{ nu: request.nu, rR: toHex32(keys.rR), createdAt: new Date().toISOString(), label }, ...load()]);
  return { type: "coffer-proof-request", network: "testnet", token: CONTRACTS.token, request };
}

/** Make a self-contained request for a shareable link: the secret half travels with the proof. */
export function createSelfRequest(): { request: DisclosureRequest; receiptKey: string } {
  const keys = generateRecipientKeys();
  return { request: newDisclosureRequest(keys), receiptKey: toHex32(keys.rR) };
}

export function parseRequest(text: string): DisclosureRequest {
  const j = JSON.parse(text) as Partial<RequestCode>;
  if (j.type !== "coffer-proof-request" || !j.request?.pR || !j.request.nu) throw new Error("That isn't a Coffer proof request.");
  if (j.token && !isCofferToken(j.token)) throw new Error("That request is for a token Coffer doesn't support.");
  return j.request;
}

export function parseProof(text: string): ProofFile {
  const j = JSON.parse(text) as Partial<ProofFile>;
  if (j.type !== "coffer-proof" || !j.bundle || !j.request) throw new Error("That isn't a Coffer proof file.");
  if (j.token && !isCofferToken(j.token)) throw new Error("That proof is for a token Coffer doesn't support.");
  return j as ProofFile;
}

const ARTIFACTS = {
  disclose_recipient: { circuit: discloseRecipientCircuit, vk: discloseRecipientVk },
  disclose_sender: { circuit: discloseSenderCircuit, vk: discloseSenderVk },
} as const;

export type CheckResult = { ok: true; result: VerifiedDisclosure; reused: boolean } | { ok: false; stage: string; message: string };

/** Stellar RPC only keeps about 7 days. Past that, answer the lookup for the one transfer from Coffer's own copy of it. */
function withEventFallback(client: ReturnType<typeof chainClient>, copy: EventCopy | null | undefined) {
  if (!copy) return client;
  const server = client.server as unknown as { getEvents: (req: { startLedger?: number }) => Promise<{ events: unknown[] }> };
  const original = server.getEvents.bind(server);
  server.getEvents = async (req) => {
    try {
      const r = await original(req);
      if (r.events.length > 0) return r;
    } catch {
      /* out of retention: use the copy below */
    }
    if (req.startLedger !== copy.ledger) return { events: [] };
    return { events: [{ id: copy.id, ledger: copy.ledger, txHash: copy.txHash, topic: copy.topic.map((t) => xdr.ScVal.fromXDR(t, "base64")), value: xdr.ScVal.fromXDR(copy.value, "base64") }] };
  };
  return client;
}

/**
 * Check a proof file against the on-chain transfer.
 * A link proof carries its own receipt key. Otherwise it must answer one of this browser's own requests.
 */
export async function checkProof(file: ProofFile, opts?: { eventCopy?: EventCopy | null }): Promise<CheckResult> {
  const mine = file.receiptKey ? null : load().find((r) => r.nu === file.request.nu);
  if (!file.receiptKey && !mine) return { ok: false, stage: "request", message: "This proof answers a request made in another browser. Only whoever made the request can check it." };
  const keys = recipientKeysFromSecret(fromHex(file.receiptKey ?? mine!.rR));
  const request = { pR: keys.pR, nu: file.receiptKey ? file.request.nu : mine!.nu }; // our own record, never the file's copy of the key
  const art = ARTIFACTS[file.bundle.circuitId];
  if (!art) return { ok: false, stage: "vk-pinning", message: "Unknown proof type." };
  ensureBrowserProver();
  const prover = proverFromArtifact(art.circuit as never, { zk: true });
  try {
    const result = await verifyDisclosure({
      client: withEventFallback(chainClient(isCofferToken(file.token) ? file.token : CONTRACTS.token), opts?.eventCopy), bundle: file.bundle, request, keys, prover,
      pinnedVk: Uint8Array.from(atob((art.vk as { vkBase64: string }).vkBase64), (c) => c.charCodeAt(0)),
    });
    const reused = !!mine?.usedAt;
    if (mine) store(load().map((r) => (r.nu === mine.nu ? { ...r, usedAt: r.usedAt ?? new Date().toISOString() } : r)));
    return { ok: true, result, reused };
  } catch (e) {
    if (e instanceof DisclosureVerifyError) return { ok: false, stage: e.stage, message: e.message };
    return { ok: false, stage: "verify-proof", message: e instanceof Error ? e.message : String(e) };
  } finally {
    void prover.destroy();
  }
}
