/**
 * Confidential RFQ swap: shared logic for the browser, the server and scripts. No path aliases here, so Node
 * scripts can import this file directly.
 *
 * Privacy:
 * - Intent amounts (sell amount and minimum receive) are sealed in the taker's browser to each allowed maker's
 *   confidential viewing key on the sell token, plus a copy to the taker's own key. Coffer's server stores only
 *   ciphertext. The quote amount is sealed back to the taker (and to the maker's own key) the same way.
 * - Sealing reuses the confidential token's own scheme: an ephemeral key R = r·H, a shared secret ecdh(r, PVK),
 *   and the token's amount mask. Only the holder of the matching viewing key can open it.
 * - At settlement each side opens the on-chain leg it receives (as the recipient) and checks the amount and its
 *   commitment before signing. The settler contract binds each signature to the hash of the other side's leg.
 */
import { Address, Keypair, StrKey, hash, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  DOMAIN, H, bytesToHex, commit, decryptWithDomain, deriveTransferBlind, ecdh, encryptAmount, fromBytesBE, hexToBytes,
  pointFromBytes, pointToBytes, randomScalar, scalarMul, sep53Payload, toHex32,
} from "stellar-confidential-token-sdk";

type Point = ReturnType<typeof pointFromBytes>;

export type SwapStatus = "posted" | "quoted" | "accepted" | "settling" | "settled" | "declined" | "cancelled" | "expired";
export const OPEN_STATUSES: SwapStatus[] = ["posted", "quoted", "accepted", "settling"];

/** An amount only the holder of one viewing key can read. Hex fields. */
export type Sealed = { R: string; c: string; n: string };
export type SealedIntent = { amount: Sealed; min: Sealed };
export type IntentSeals = { taker: SealedIntent; makers: Record<string, SealedIntent> };
export type QuoteSeals = { taker: Sealed; maker: Sealed };

export type SwapEvent = { s: SwapStatus | "failed"; at: number; by?: string; tx?: string; note?: string };
export type Swap = {
  id: string;
  taker: string;
  tokenA: string;
  tokenB: string;
  seals: IntentSeals;
  expiresAt: number;
  status: SwapStatus;
  maker: string | null;
  quoteId: string | null;
  quoteSeals: QuoteSeals | null;
  dataB: string | null;
  quoteExpiryLedger: number | null;
  quoteExpiresAt: number | null;
  takerAuth: string | null;
  dataA: string | null;
  settleTx: string | null;
  note: string | null;
  events: SwapEvent[];
  createdAt: number;
  updatedAt: number;
};

const LEDGER_SECONDS = 5;
export const ledgersFor = (ms: number) => Math.ceil(ms / 1000 / LEDGER_SECONDS);
/** Longest quote the settler accepts (must stay under the contract's MAX_QUOTE_WINDOW of 17,280 ledgers). */
export const MAX_QUOTE_MS = 6 * 60 * 60 * 1000;
const MAX_AMOUNT = 1n << 120n;

const hex = (u: Uint8Array) => bytesToHex(u).replace(/^0x/, "");
const unhex = (h: string) => hexToBytes(h.startsWith("0x") ? h : "0x" + h);

/** Seal `amount` so only the owner of viewing key `vk` (where pvk = vk·H) can open it. */
export function sealAmount(pvk: Point, amount: bigint): Sealed {
  const r = randomScalar();
  const n = randomScalar();
  const s = ecdh(r, pvk);
  return { R: hex(pointToBytes(scalarMul(r, H))), c: toHex32(encryptAmount(amount, s, n)).replace(/^0x/, ""), n: toHex32(n).replace(/^0x/, "") };
}

export function openSealed(vk: bigint, sealed: Sealed): bigint | null {
  try {
    const s = ecdh(vk, pointFromBytes(unhex(sealed.R)));
    const v = decryptWithDomain(fromBytesBE(unhex(sealed.c)), DOMAIN.TRANSFER_AMOUNT, s, fromBytesBE(unhex(sealed.n)));
    return v < MAX_AMOUNT ? v : null;
  } catch {
    return null;
  }
}

export function sealIntent(pvk: Point, amount: bigint, min: bigint): SealedIntent {
  return { amount: sealAmount(pvk, amount), min: sealAmount(pvk, min) };
}
export function openIntent(vk: bigint, s: SealedIntent | undefined): { amount: bigint; min: bigint } | null {
  if (!s) return null;
  const amount = openSealed(vk, s.amount);
  const min = openSealed(vk, s.min);
  return amount === null || min === null ? null : { amount, min };
}

/** Raw bytes inside a confidential_transfer `data` argument (an ScVal::Bytes, base64 XDR). */
function dataBytes(dataB64: string): Uint8Array {
  return new Uint8Array(xdr.ScVal.fromXDR(dataB64, "base64").bytes());
}

/** sha256 of a leg's data bytes: exactly what the settler binds into the counterparty's authorization. */
export function legHash(dataB64: string): Uint8Array {
  return new Uint8Array(hash(Buffer.from(dataBytes(dataB64))));
}

/**
 * Open the confidential_transfer leg you receive: decrypt its amount with your viewing key and check it against
 * the leg's amount commitment (which the on-chain proof ties to the real transfer). Null if it isn't for you.
 */
export function openLeg(vk: bigint, dataB64: string): bigint | null {
  try {
    const env = xdr.ScVal.fromXDR(Buffer.from(dataBytes(dataB64)));
    const get = (m: xdr.ScVal, k: string) => m.map()!.find((e) => e.key().sym().toString() === k)!.val();
    const p = get(env, "payload");
    const b = (k: string) => new Uint8Array(get(p, k).bytes());
    const s = ecdh(vk, pointFromBytes(b("r_e_point")));
    const sigma = fromBytesBE(b("sigma"));
    const v = decryptWithDomain(fromBytesBE(b("v_tilde")), DOMAIN.TRANSFER_AMOUNT, s, sigma);
    if (v >= MAX_AMOUNT) return null;
    const want = hex(pointToBytes(commit(v, deriveTransferBlind(s, sigma))));
    return want === hex(b("c_transfer")) ? v : null;
  } catch {
    return null;
  }
}

/** settle(quote_id, expiry_ledger, taker, token_a, data_a, maker, token_b, data_b) */
export function settleArgs(p: { quoteId: string; expiryLedger: number; taker: string; tokenA: string; dataA: string; maker: string; tokenB: string; dataB: string }): xdr.ScVal[] {
  return [
    xdr.ScVal.scvBytes(Buffer.from(unhex(p.quoteId))),
    xdr.ScVal.scvU32(p.expiryLedger),
    new Address(p.taker).toScVal(),
    new Address(p.tokenA).toScVal(),
    xdr.ScVal.fromXDR(p.dataA, "base64"),
    new Address(p.maker).toScVal(),
    new Address(p.tokenB).toScVal(),
    xdr.ScVal.fromXDR(p.dataB, "base64"),
  ];
}

export const newQuoteId = () => hex(crypto.getRandomValues(new Uint8Array(32)));

/** What an account signs (SEP-53) to post, quote, decline or cancel. */
export const swapMessage = (action: string, id: string, ts: number) => `Coffer swap: ${action} ${id} at ${ts}`;
export const swapMessagePayload = (action: string, id: string, ts: number) => sep53Payload(new TextEncoder().encode(swapMessage(action, id, ts)));
export function verifySwapMessage(addr: string, action: string, id: string, ts: number, sigHex: string): boolean {
  try {
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > 15 * 60_000) return false;
    return Keypair.fromPublicKey(addr).verify(Buffer.from(swapMessagePayload(action, id, ts)), Buffer.from(sigHex, "hex"));
  } catch {
    return false;
  }
}

/** The preimage an address signs for a Soroban auth entry, and its sha256 payload. */
export function authPreimage(entry: xdr.SorobanAuthorizationEntry, networkPassphrase: string, expiryLedger: number) {
  const cred = entry.credentials().address();
  const pre = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({ networkId: hash(Buffer.from(networkPassphrase)), nonce: cred.nonce(), signatureExpirationLedger: expiryLedger, invocation: entry.rootInvocation() }),
  );
  return { preimage: pre.toXDR("base64"), payload: hash(pre.toXDR()).toString("hex") };
}

/** Attach an ed25519 account signature to an address auth entry (same layout as the Stellar SDK's authorizeEntry). */
export function attachSignature(entry: xdr.SorobanAuthorizationEntry, signer: string, expiryLedger: number, sigHex: string): xdr.SorobanAuthorizationEntry {
  const e = xdr.SorobanAuthorizationEntry.fromXDR(entry.toXDR());
  const cred = e.credentials().address();
  cred.signatureExpirationLedger(expiryLedger);
  cred.signature(
    xdr.ScVal.scvVec([
      nativeToScVal({ public_key: StrKey.decodeEd25519PublicKey(signer), signature: Buffer.from(sigHex, "hex") }, { type: { public_key: ["symbol", null], signature: ["symbol", null] } }),
    ]),
  );
  return e;
}

/** Checks a signed taker auth entry: right account, right quote, bound to the stored maker leg, valid signature. */
export function checkTakerAuth(entryB64: string, p: { taker: string; swapContract: string; quoteId: string; expiryLedger: number; dataA: string; dataB: string; networkPassphrase: string }): string | null {
  try {
    const e = xdr.SorobanAuthorizationEntry.fromXDR(entryB64, "base64");
    const c = e.credentials();
    if (c.switch().name !== "sorobanCredentialsAddress") return "Not an account signature";
    const cred = c.address();
    if (Address.fromScAddress(cred.address()).toString() !== p.taker) return "Signed by the wrong account";
    if (cred.signatureExpirationLedger() !== p.expiryLedger) return "Signature expiry doesn't match the quote";
    const fn = e.rootInvocation().function().contractFn();
    if (Address.fromScAddress(fn.contractAddress()).toString() !== p.swapContract || fn.functionName().toString() !== "settle") return "Not a swap signature";
    const args = fn.args();
    if (hex(new Uint8Array(args[0]!.bytes())) !== p.quoteId) return "Signed for a different quote";
    if (hex(new Uint8Array(args[5]!.bytes())) !== hex(legHash(p.dataB))) return "Signed for a different maker payment";
    const sub = e.rootInvocation().subInvocations()[0]?.function().contractFn();
    if (!sub || sub.args()[2]!.toXDR("base64") !== p.dataA) return "Signed for a different payment";
    const { payload } = authPreimage(e, p.networkPassphrase, cred.signatureExpirationLedger());
    const sig = cred.signature().vec()![0]!.map()!.find((m) => m.key().sym().toString() === "signature")!.val().bytes();
    return Keypair.fromPublicKey(p.taker).verify(Buffer.from(payload, "hex"), sig) ? null : "Signature doesn't verify";
  } catch (err) {
    return "Unreadable signature: " + (err instanceof Error ? err.message : String(err));
  }
}
