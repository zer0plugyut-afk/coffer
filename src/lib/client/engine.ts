"use client";

/**
 * Coffer's confidential wallet engine, in the browser. Proofs are made here (bb.js); the confidential key never
 * leaves the device. Every chain call goes through Coffer's own /api/rpc gateway.
 */
import { Address, Asset, Contract, Operation, TransactionBuilder, Keypair, BASE_FEE, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import {
  ChainClient, DOMAIN, LocalStorageStore, StateDivergedError, StateEngine, StateUnverifiedError, addressToField, buildRegisterWitness,
  buildTransferWitness, buildWithdrawWitness, decryptWithDomain, deriveKeys, deriveSk, disclosureNonce, disclosureOriginator, ecdh,
  encodeRegisterData, encodeTransferData, encodeWithdrawData, fetchEvents, fromHex, isDisclosableEvent, proveRecipientDisclosure,
  proveSenderDisclosure, proverFromArtifact, senderEphemeralScalar, sep53Payload, skSigningMessage, toHex32,
  type CircuitProver, type DisclosableEvent, type DisclosureBundle, type DisclosureRequest, type KeyPair, type Opening,
} from "stellar-confidential-token-sdk";
import registerCircuit from "stellar-confidential-token-sdk/circuits/register.json";
import transferCircuit from "stellar-confidential-token-sdk/circuits/transfer.json";
import withdrawCircuit from "stellar-confidential-token-sdk/circuits/withdraw.json";
import discloseRecipientCircuit from "stellar-confidential-token-sdk/circuits/disclosure/disclose_recipient.json";
import discloseSenderCircuit from "stellar-confidential-token-sdk/circuits/disclosure/disclose_sender.json";
import { AUDITOR_ID, CONTRACTS, DEPLOYED_LEDGER, NETWORK, tokenByContract, type TokenInfo } from "@/lib/config";
import { ensureBrowserProver } from "./bb-loader";
import type { CofferSigner } from "./signers";

export type Phase = "proving" | "signing" | "submitting" | "done";
type OnPhase = (p: Phase) => void;

type CircuitName = "register" | "transfer" | "withdraw" | "disclose_recipient" | "disclose_sender";
const CIRCUITS = {
  register: registerCircuit, transfer: transferCircuit, withdraw: withdrawCircuit,
  disclose_recipient: discloseRecipientCircuit, disclose_sender: discloseSenderCircuit,
} as unknown as Record<CircuitName, { bytecode: string } & Record<string, unknown>>;

/* ───────────── Faster event scans ───────────── */

/**
 * Soroban RPC scans only about 10,000 ledgers per getEvents call, so reading the ~7-day window takes ~13
 * back-to-back calls per token (about 3 s each). When a scan covers a long ledger range, split the range into
 * chunks and read them at the same time, then hand the SDK the combined result with the same resume cursor.
 */
type EventsReq = { startLedger?: number; endLedger?: number; cursor?: string; filters?: unknown; limit?: number } & Record<string, unknown>;
type RawEvent = { id: string; ledger: number };
type EventsResp = { events: RawEvent[]; cursor?: string; latestLedger: number } & Record<string, unknown>;
const PARALLEL_MIN_SPAN = 12_000;
const PARALLEL_CHUNKS = 8;

const cursorLedgerOf = (c: string) => Number(BigInt(c.split("-")[0]!) >> 32n);

function speedUpEventScans(client: ChainClient) {
  const server = client.server as unknown as { getEvents: (r: EventsReq) => Promise<EventsResp>; getHealth: () => Promise<{ oldestLedger?: number; latestLedger: number }> };
  const orig = server.getEvents.bind(server);
  server.getEvents = async (req: EventsReq) => {
    try {
      let from: number | undefined;
      if (req.cursor) {
        // Resume cursors sit at the end of a fully scanned ledger, so the next ledger is a safe range start.
        if (req.cursor.endsWith("-4294967295")) from = cursorLedgerOf(req.cursor) + 1;
      } else if (typeof req.startLedger === "number") from = req.startLedger;
      if (from === undefined || req.endLedger !== undefined) return orig(req);
      const health = await server.getHealth();
      const latest = health.latestLedger;
      if (health.oldestLedger && from <= health.oldestLedger) from = health.oldestLedger + 1;
      const span = latest - from;
      if (!(span > PARALLEL_MIN_SPAN)) return orig(req);
      const end = latest + 1;
      const n = Math.min(PARALLEL_CHUNKS, Math.ceil(span / 6_000));
      const step = Math.ceil((end - from) / n);
      const parts = await Promise.all(
        Array.from({ length: n }, async (_, i) => {
          const s = from! + i * step;
          const e = Math.min(end, s + step);
          if (s >= e) return { events: [] as RawEvent[], cursor: undefined as string | undefined, latestLedger: latest, base: undefined as EventsResp | undefined };
          const events: RawEvent[] = [];
          let cursor: string | undefined;
          let resp: EventsResp | undefined;
          for (let guard = 0; guard < 60; guard++) {
            const r: EventsResp = cursor
              ? await orig({ filters: req.filters, cursor, limit: 1000 })
              : await orig({ filters: req.filters, startLedger: s, endLedger: e, limit: 1000 });
            resp = r;
            for (const ev of r.events ?? []) if (ev.ledger < e) events.push(ev);
            const prev = cursor;
            cursor = r.cursor;
            if (!cursor || cursorLedgerOf(cursor) >= e - 1 || cursor === prev) break;
          }
          return { events, cursor, latestLedger: resp?.latestLedger ?? latest, base: resp };
        }),
      );
      const last = parts[parts.length - 1]!;
      if (!last.cursor || !last.base) return orig(req);
      const seen = new Set<string>();
      const events: RawEvent[] = [];
      for (const part of parts) for (const ev of part.events) if (!seen.has(ev.id)) { seen.add(ev.id); events.push(ev); }
      return { ...last.base, events, cursor: last.cursor, latestLedger: last.latestLedger } as EventsResp;
    } catch {
      return orig(req);
    }
  };
}

export function rpcGateway(): string {
  return `${window.location.origin}/api/rpc`;
}

export function chainClient(token: string = CONTRACTS.token): ChainClient {
  const client = new ChainClient({ rpcUrl: rpcGateway(), networkPassphrase: NETWORK.passphrase, contracts: { token, verifier: CONTRACTS.verifier, auditor: CONTRACTS.auditor } });
  speedUpEventScans(client);
  return client;
}

/** Wraps a signer so the UI learns when the wallet prompt is up and when the transaction is on its way. */
function phased(signer: CofferSigner, onPhase?: OnPhase) {
  return {
    publicKey: signer.publicKey,
    async sign(x: string) {
      onPhase?.("signing");
      const s = await signer.sign(x);
      onPhase?.("submitting");
      return s;
    },
  };
}

const skKey = (token: string, addr: string) => `coffer:sk:${token}:${addr}`;

/** Confidential key from a wallet signature over a token- and account-bound message (stellar-confidential signer root). */
async function deriveConfidentialSk(signer: CofferSigner, token: string): Promise<bigint> {
  const message = skSigningMessage(token, signer.publicKey);
  const text = new TextDecoder().decode(message);
  const payload = sep53Payload(message);
  const key = Keypair.fromPublicKey(signer.publicKey);
  const tries = signer.kind === "varial" ? 2 : 1;
  const roots: Uint8Array[] = [];
  for (let i = 0; i < tries; i++) {
    const root = await signer.signMessage(text, payload);
    if (!key.verify(payload as Buffer, root as Buffer)) throw new Error("That signature doesn't match your account, so no key was made.");
    roots.push(root);
  }
  if (roots.length === 2 && roots[0]!.some((b, i) => b !== roots[1]![i])) throw new Error("Your wallet gave two different signatures, so the key couldn't be made safely.");
  return deriveSk(roots[0]!, token, signer.publicKey).sk;
}

export type Health = "ok" | "diverged" | "unverified";
export interface PrivateView {
  registered: boolean;
  auditorId: number | null;
  spendable: bigint;
  pending: bigint;
  health: Health;
  syncedLedger: number;
}

/** Something a private account can do. Each becomes one contract call. */
export type Action =
  | { kind: "register"; auditorId: number }
  | { kind: "shield"; amount: bigint; from: string }
  | { kind: "merge" }
  | { kind: "send"; to: string; amount: bigint }
  | { kind: "unshield"; amount: bigint; to: string }
  | { kind: "public-send"; to: string; amount: bigint };

export type BuiltCall = { contract: string; method: string; args: xdr.ScVal[]; next?: Opening };

const addrVal = (a: string) => new Address(a).toScVal();
const i128 = (v: bigint) => nativeToScVal(v, { type: "i128" });

/**
 * A confidential account's keys and locally replayed balance (a personal wallet or a Safe). Builds the contract call
 * for each action, making the proof in the browser when one is needed, and decrypts its own transfer amounts.
 */
export class PrivateAccount {
  private provers = new Map<CircuitName, CircuitProver>();
  constructor(
    readonly address: string,
    readonly keys: KeyPair,
    readonly client: ChainClient,
    private engine: StateEngine,
  ) {}

  static open(address: string, keys: KeyPair, token: string = CONTRACTS.token): PrivateAccount {
    ensureBrowserProver();
    const client = chainClient(token);
    const engine = new StateEngine({ client, store: new LocalStorageStore(`coffer:state:${token}:`), keys, address, fromLedger: DEPLOYED_LEDGER });
    return new PrivateAccount(address, keys, client, engine);
  }

  private prover(name: CircuitName): CircuitProver {
    let p = this.provers.get(name);
    if (!p) {
      p = proverFromArtifact(CIRCUITS[name], name.startsWith("disclose") ? { zk: true } : undefined);
      this.provers.set(name, p);
    }
    return p;
  }

  private viewing: Promise<PrivateView> | null = null;

  /** One sync at a time per account: overlapping syncs could replay the same events twice. */
  view(): Promise<PrivateView> {
    if (!this.viewing) this.viewing = this.readView().finally(() => { this.viewing = null; });
    return this.viewing;
  }

  private async readView(): Promise<PrivateView> {
    let health: Health = "ok";
    let state!: Awaited<ReturnType<StateEngine["sync"]>>;
    // The registration/auditor read doesn't depend on the event sync, so run both together.
    const onchainP = this.client.confidentialBalance(this.address);
    onchainP.catch(() => undefined);
    try {
      state = await this.engine.sync();
    } catch (e) {
      if (e instanceof StateDivergedError) health = "diverged";
      else if (e instanceof StateUnverifiedError) health = "unverified";
      else {
        // Event history can fail (an old cursor aged out of the RPC window, a gateway hiccup). If this account's
        // on-chain private balance is still exactly what the saved state opens to, the saved balance is correct.
        const saved = await this.engine.current().catch(() => null);
        const report = saved ? await this.engine.verifyAgainstChain().catch(() => null) : null;
        if (!saved || !report?.ok) throw e;
        health = "unverified";
        state = saved;
      }
    }
    const onchain = await onchainP;
    return { registered: !!onchain, auditorId: onchain?.auditorId ?? null, spendable: state.spendable.v, pending: state.receiving.v, health, syncedLedger: state.syncedLedger };
  }

  private async spendable(): Promise<Opening> {
    try {
      await this.engine.sync();
    } catch (e) {
      if (!(e instanceof StateDivergedError && e.report.spendableOk)) throw e;
    }
    return this.engine.spendableForProof();
  }

  private async ownAuditorKey() {
    const me = await this.client.confidentialBalance(this.address);
    if (!me) throw new Error("Set up the private balance first.");
    return this.client.auditorKey(me.auditorId);
  }

  /** The contract call for one action. Proofs are made here, in the browser. */
  async build(a: Action, onPhase?: OnPhase): Promise<BuiltCall> {
    const token = this.client.cfg.contracts.token;
    switch (a.kind) {
      case "register": {
        const w = buildRegisterWitness(this.keys, this.address);
        onPhase?.("proving");
        const { proof } = await this.prover("register").prove(w.inputs);
        return { contract: token, method: "register", args: [addrVal(this.address), xdr.ScVal.scvU32(a.auditorId), encodeRegisterData(w, proof)] };
      }
      case "shield":
        return { contract: token, method: "deposit", args: [addrVal(a.from), addrVal(this.address), i128(a.amount)] };
      case "merge":
        return { contract: token, method: "merge", args: [addrVal(this.address)] };
      case "public-send":
        return { contract: tokenByContract(token).underlying, method: "transfer", args: [addrVal(this.address), addrVal(a.to), i128(a.amount)] };
      case "send": {
        const recipient = await this.client.confidentialBalance(a.to);
        if (!recipient) throw new Error("This account hasn't set up a private balance yet, so it can't receive private transfers.");
        const [kAudR, kAudS] = await Promise.all([this.client.auditorKey(recipient.auditorId), this.ownAuditorKey()]);
        const { v, r } = await this.spendable();
        if (v < a.amount) throw new Error("That's more than the spendable private balance.");
        const w = buildTransferWitness({ keys: this.keys, v, r, amount: a.amount, pvkB: recipient.viewingPublicKey, kAudR, kAudS });
        onPhase?.("proving");
        const { proof } = await this.prover("transfer").prove(w.inputs);
        return { contract: token, method: "confidential_transfer", args: [addrVal(this.address), addrVal(a.to), encodeTransferData(w, proof)], next: w.next };
      }
      case "unshield": {
        const kAudS = await this.ownAuditorKey();
        const { v, r } = await this.spendable();
        if (v < a.amount) throw new Error("That's more than the spendable private balance.");
        const w = buildWithdrawWitness({ keys: this.keys, v, r, amount: a.amount, kAudS });
        onPhase?.("proving");
        const { proof } = await this.prover("withdraw").prove(w.inputs);
        return { contract: token, method: "withdraw", args: [addrVal(this.address), addrVal(a.to), i128(a.amount), encodeWithdrawData(w, proof)], next: w.next };
      }
    }
  }

  /** After a transfer or withdraw lands: keep the new spendable opening (the event replay reaches the same value). */
  async commit(b: BuiltCall) {
    if (b.next) await this.engine.setSpendable(b.next).catch(() => {});
  }

  /** The private transfer in `txHash`, read from the chain through Coffer's gateway. */
  async findTransfer(txHash: string, ledger: number): Promise<DisclosableEvent> {
    const r = await fetchEvents(this.client, { startLedger: ledger });
    const ev = r.events.find((e) => e.txHash === txHash && isDisclosableEvent(e));
    if (!ev || !isDisclosableEvent(ev)) throw new Error("That private transfer isn't in the last 7 days of Stellar history.");
    return ev;
  }

  /** Amount of a private transfer this account sent or received, or null when these keys can't open it. */
  async transferAmount(ev: DisclosableEvent): Promise<bigint | null> {
    const sigma = disclosureNonce(ev);
    if (ev.to === this.address) return this.engine.decryptIncoming(ev.rE, ev.vTilde, sigma).vTransfer;
    if (disclosureOriginator(ev).account !== this.address) return null;
    const rE = senderEphemeralScalar(this.keys, { rE: ev.rE, sigma });
    if (rE === null) return null;
    const recipient = await this.client.confidentialBalance(ev.to);
    if (!recipient) return null;
    const v = decryptWithDomain(ev.vTilde, DOMAIN.TRANSFER_AMOUNT, ecdh(rE, recipient.viewingPublicKey), sigma);
    return v >= 1n << 127n ? null : v;
  }

  /** Selective disclosure: a proof that this account sent (D-sender) or received (D-recipient) this transfer, bound to one request. */
  async shareProof(ev: DisclosableEvent, request: DisclosureRequest): Promise<{ bundle: DisclosureBundle; role: "sender" | "recipient" }> {
    if (ev.to === this.address) {
      const bundle = await proveRecipientDisclosure({ keys: this.keys, event: ev, request, prover: this.prover("disclose_recipient") });
      return { bundle, role: "recipient" };
    }
    if (disclosureOriginator(ev).account !== this.address) throw new Error("This account didn't send or receive that transfer.");
    const recipient = await this.client.confidentialBalance(ev.to);
    if (!recipient) throw new Error("The recipient's private balance can't be read.");
    const out = await proveSenderDisclosure({ keys: this.keys, event: ev, pvkB: recipient.viewingPublicKey, request, prover: this.prover("disclose_sender") });
    if (!out.disclosable) throw new Error("This transfer wasn't sent with these keys, so it can't be proven from here.");
    return { bundle: out.bundle, role: "sender" };
  }

  exportKey(): string {
    return toHex32(this.keys.sk);
  }

  async destroy() {
    await Promise.all([...this.provers.values()].map((p) => p.destroy()));
    this.provers.clear();
  }
}

/** Your personal confidential wallet: a PrivateAccount whose key comes from your wallet signature. */
export class CofferWallet {
  private constructor(
    readonly signer: CofferSigner,
    readonly token: TokenInfo,
    readonly account: PrivateAccount,
  ) {}

  get address() {
    return this.signer.publicKey;
  }
  get client() {
    return this.account.client;
  }

  /** Unlock: derive (or reuse this session's) confidential key and open the local balance state. */
  static async open(signer: CofferSigner, token: TokenInfo): Promise<CofferWallet> {
    ensureBrowserProver();
    const client = chainClient(token.contract);
    const addrF = addressToField(token.contract);
    const onchain = await client.confidentialBalance(signer.publicKey);
    const matches = (k: KeyPair) => !onchain || onchain.spendingKey.equals(k.Y);
    const store = signer.kind === "burner" ? localStorage : sessionStorage;
    const cached = store.getItem(skKey(token.contract, signer.publicKey));
    let keys = cached ? deriveKeys(fromHex(cached), addrF) : null;
    if (keys && !matches(keys)) keys = null;
    if (!keys) {
      keys = deriveKeys(await deriveConfidentialSk(signer, token.contract), addrF);
      if (!matches(keys)) throw new Error("This account was set up with a different key, so it can't be opened here.");
      store.setItem(skKey(token.contract, signer.publicKey), toHex32(keys.sk));
    }
    return new CofferWallet(signer, token, PrivateAccount.open(signer.publicKey, keys, token.contract));
  }

  exportKey(): string {
    return this.account.exportKey();
  }
  view(): Promise<PrivateView> {
    return this.account.view();
  }

  private async run(a: Action, onPhase?: OnPhase): Promise<string> {
    const b = await this.account.build(a, onPhase);
    const r = await this.client.invoke(b.contract, b.method, b.args, phased(this.signer, onPhase));
    await this.account.commit(b);
    onPhase?.("done");
    return r.hash;
  }

  register(onPhase?: OnPhase) {
    return this.run({ kind: "register", auditorId: AUDITOR_ID }, onPhase);
  }
  /** Shield: public tokens → your pending private balance. */
  shield(amount: bigint, onPhase?: OnPhase) {
    return this.run({ kind: "shield", amount, from: this.address }, onPhase);
  }
  /** Shield straight into another private balance, such as a Safe's. */
  shieldInto(to: string, amount: bigint, onPhase?: OnPhase): Promise<string> {
    return this.client
      .invoke(this.token.contract, "deposit", [addrVal(this.address), addrVal(to), i128(amount)], phased(this.signer, onPhase))
      .then((r) => (onPhase?.("done"), r.hash));
  }
  merge(onPhase?: OnPhase) {
    return this.run({ kind: "merge" }, onPhase);
  }
  sendPrivately(to: string, amount: bigint, onPhase?: OnPhase) {
    return this.run({ kind: "send", to, amount }, onPhase);
  }
  unshield(amount: bigint, onPhase?: OnPhase) {
    return this.run({ kind: "unshield", amount, to: this.address }, onPhase);
  }
  destroy() {
    return this.account.destroy();
  }
}

/**
 * Public payment, submitted through Coffer's server. XLM uses a classic payment (or account creation for a new
 * account); the test tokens USDC, EURC, WBTC and USDT are SEP-41 transfers on their token contracts.
 */
export async function sendPublicXlm(signer: CofferSigner, to: string, amount: bigint, destinationFunded: boolean, onPhase?: OnPhase, token?: TokenInfo): Promise<string> {
  const client = chainClient();
  const source = await client.server.getAccount(signer.publicKey);
  const xlm = (Number(amount) / 1e7).toFixed(7);
  const op = token && token.underlyingSymbol !== "XLM"
    ? new Contract(token.underlying).call("transfer", addrVal(signer.publicKey), addrVal(to), i128(amount))
    : destinationFunded
      ? Operation.payment({ destination: to, asset: Asset.native(), amount: xlm })
      : Operation.createAccount({ destination: to, startingBalance: xlm });
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase }).addOperation(op).setTimeout(120).build();
  onPhase?.("signing");
  const signed = await signer.sign(tx.toXDR());
  onPhase?.("submitting");
  const r = await fetch("/api/tx/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ xdr: signed }) });
  const j = (await r.json()) as { hash?: string; error?: string };
  if (!r.ok || !j.hash) throw new Error(j.error ?? "The payment didn't go through");
  onPhase?.("done");
  return j.hash;
}

/** Turn SDK/contract errors into plain words. */
export function friendlyError(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  if (/User declined|rejected|cancel/i.test(m)) return "You cancelled the request in your wallet.";
  if (/insufficient|underfunded|balance/i.test(m) && !/private/i.test(m)) return m.length < 140 ? m : "Not enough XLM in this account for that.";
  if (/AccountAlreadyRegistered|3500/.test(m)) return "This account already has a private balance.";
  if (/not found|Account not found/i.test(m)) return "This account isn't on Testnet yet. Fund it with test XLM first.";
  return m.length > 220 ? `${m.slice(0, 220)}…` : m;
}
