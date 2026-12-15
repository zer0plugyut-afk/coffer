/**
 * Coffer Safe + selective disclosure E2E on Stellar Testnet, driven through Coffer's own API (BASE):
 *
 *   (a) deploy a 2-of-3 Safe → record it (server registers its own auditor id) → propose "set up private balance",
 *       2nd owner approves, 3rd executes → a member shields 5 XLM into the Safe → merge (2 sigs) →
 *       private send 2 XLM from the Safe to a personal wallet (2 sigs) → audit the transfer with the Safe's auditor key
 *   (b) D-recipient (personal wallet) and D-sender (Safe) disclosure proofs for that transfer, each bound to a fresh
 *       verifier request, verified against the on-chain event through BASE/api/rpc.
 *
 * Test keys live in memory only. Usage: BASE=http://localhost:3311 node scripts/e2e-safe.mjs
 */
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { Address, Keypair, Networks, TransactionBuilder, BASE_FEE, xdr } from "@stellar/stellar-sdk";
import {
  ChainClient, CircuitProver, H, MemoryStore, StateEngine, addressToField, auditTransferSenderChannel, buildRegisterWitness, buildTransferWitness,
  deriveKeys, encodeRegisterData, encodeTransferData, fetchEvents, generateRecipientKeys, isDisclosableEvent, keypairSigner, newDisclosureRequest,
  pointToBytes, proveRecipientDisclosure, proveSenderDisclosure, proverFromArtifact, randomScalar, scalarMul, submitDeposit, submitRegister, toHex32, verifyDisclosure,
} from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { buildSafeExecution, deploySafeOp, predictSafeAddress, prepareSafeCall, signPayload } from "../src/lib/safe-core.ts";
import { lockVault } from "../src/lib/client/vault.ts";

const BASE = process.env.BASE || "http://localhost:3311";
const D = JSON.parse(readFileSync(new URL("../src/lib/deployment.json", import.meta.url), "utf8"));
const P = Networks.TESTNET;
const client = new ChainClient({ rpcUrl: `${BASE}/api/rpc`, networkPassphrase: P, contracts: { token: D.token, verifier: D.verifier, auditor: D.auditor } });
const server = client.server;
const out = {};
const log = (k, v) => { out[k] = v; console.log(k.padEnd(18), v); };
const hex = (u) => Buffer.from(u).toString("hex");
const assert = (c, m) => { if (!c) throw new Error(m); };

async function api(path, body) {
  const r = await fetch(BASE + path, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${path}: ${j.error}`);
  return j;
}
async function submitTx(tx, kp) { tx.sign(kp); return (await api("/api/tx/submit", { xdr: tx.toXDR() })).hash; }

const { sequence: startLedger } = await server.getLatestLedger();
const addrF = addressToField(D.token);
const provers = {
  register: new CircuitProver(loadCircuit("register")),
  transfer: new CircuitProver(loadCircuit("transfer")),
  dR: proverFromArtifact(JSON.parse(readFileSync("node_modules/stellar-confidential-token-sdk/circuits/disclosure/disclose_recipient.json", "utf8")), { zk: true }),
  dS: proverFromArtifact(JSON.parse(readFileSync("node_modules/stellar-confidential-token-sdk/circuits/disclosure/disclose_sender.json", "utf8")), { zk: true }),
};
const vk = (n) => Buffer.from(JSON.parse(readFileSync(`node_modules/stellar-confidential-token-sdk/circuits/disclosure/${n}.vk.json`, "utf8")).vkBase64, "base64");

try {
  // Owners A, B, C and a personal wallet W — funded through Coffer's faucet route.
  const [A, B, C, W] = [Keypair.random(), Keypair.random(), Keypair.random(), Keypair.random()];
  await Promise.all([A, B, C, W].map((k) => api("/api/faucet", { address: k.publicKey() })));
  const owners = [A, B, C].map((k) => k.publicKey());

  // (a1) Deploy the 2-of-3 Safe.
  const salt = randomBytes(32);
  const safe = predictSafeAddress(A.publicKey(), salt, P);
  const deployTx = await server.prepareTransaction(new TransactionBuilder(await server.getAccount(A.publicKey()), { fee: BASE_FEE, networkPassphrase: P })
    .addOperation(deploySafeOp(A.publicKey(), D.safeWasmHash, "E2E Treasury", owners, 2, salt)).setTimeout(120).build());
  log("safe", safe);
  log("deploySafe", await submitTx(deployTx, A));

  // (a2) Record it: the server checks the contract and registers the Safe's own auditor id.
  const safeKeys = deriveKeys(randomScalar(), addrF);
  const kSafe = randomScalar();
  const vault = await lockVault({ sk: toHex32(safeKeys.sk), auditor: toHex32(kSafe) }, "e2e-safe-password-" + hex(randomBytes(6)));
  const rec = await api("/api/safes", { address: safe, auditorKey: hex(pointToBytes(scalarMul(kSafe, H))), vault, createdTx: out.deploySafe, creator: A.publicKey() });
  assert(rec.threshold === 2 && rec.owners.length === 3, "safe config");
  log("safeAuditorId", rec.auditorId);
  log("registerAuditor", rec.auditorTx);

  const safeEngine = new StateEngine({ client, store: new MemoryStore(), keys: safeKeys, address: safe, fromLedger: startLedger - 5 });
  const signers = { A, B, C };
  async function runProposal(label, kind, method, args, proposer, approver, executor, to = null) {
    const call = await prepareSafeCall(server, P, proposer.publicKey(), safe, D.token, method, args);
    const p = await api(`/api/safes/${safe}/proposals`, { kind, to, sealed: null, call, proposer: proposer.publicKey(), signature: signPayload(proposer, call.payload) });
    const p2 = await api(`/api/safes/${safe}/proposals/${p.id}`, { action: "approve", owner: approver.publicKey(), signature: signPayload(approver, call.payload) });
    assert(Object.keys(p2.signatures).length === 2, "2 signatures");
    const sigs = Object.entries(p2.signatures).map(([owner, signature]) => ({ owner, signature }));
    const tx = await buildSafeExecution(server, P, executor.publicKey(), p2.call, sigs);
    const h = await submitTx(tx, executor);
    let done;
    for (let i = 0; i < 6 && !done; i++) { try { done = await api(`/api/safes/${safe}/proposals/${p.id}`, { action: "executed", hash: h, owner: executor.publicKey() }); } catch { await new Promise((r) => setTimeout(r, 2000)); } }
    assert(done?.status === "executed", "proposal marked executed");
    log(label, h);
    return h;
  }

  // (a3) Set up the Safe's private balance: proposed by A, approved by B, executed by C.
  const rw = buildRegisterWitness(safeKeys, safe);
  const { proof: rp } = await provers.register.prove(rw.inputs);
  await runProposal("safeRegister", "register", "register", [new Address(safe).toScVal(), xdr.ScVal.scvU32(rec.auditorId), encodeRegisterData(rw, rp)], A, B, C);

  // W: a personal wallet (auditor 0) that shields 5 XLM straight into the Safe's private balance.
  const wKeys = deriveKeys(randomScalar(), addrF);
  const wSigner = keypairSigner(W.secret(), P);
  const ww = buildRegisterWitness(wKeys, W.publicKey());
  const { proof: wp } = await provers.register.prove(ww.inputs);
  log("walletRegister", (await submitRegister(client, wSigner, W.publicKey(), 0, ww, wp)).hash);
  log("shieldIntoSafe", (await submitDeposit(client, wSigner, W.publicKey(), safe, 50_000_000n)).hash);

  // (a4) Merge: proposed by B, approved by C, executed by A.
  await runProposal("safeMerge", "merge", "merge", [new Address(safe).toScVal()], B, C, A);

  // (a5) Private send 2 XLM Safe → W: proposed by A, approved by C, executed by B.
  await safeEngine.sync();
  const { v, r } = await safeEngine.spendableForProof();
  assert(v === 50_000_000n, `safe spendable ${v}`);
  const recipient = await client.confidentialBalance(W.publicKey());
  const [kAudR, kAudS] = await Promise.all([client.auditorKey(recipient.auditorId), client.auditorKey(rec.auditorId)]);
  const tw = buildTransferWitness({ keys: safeKeys, v, r, amount: 20_000_000n, pvkB: recipient.viewingPublicKey, kAudR, kAudS });
  const { proof: tp } = await provers.transfer.prove(tw.inputs);
  const sendHash = await runProposal("safePrivateSend", "send", "confidential_transfer", [new Address(safe).toScVal(), new Address(W.publicKey()).toScVal(), encodeTransferData(tw, tp)], A, C, B, W.publicKey());
  const after = await safeEngine.sync();
  assert(after.spendable.v === 30_000_000n, `safe spendable after send ${after.spendable.v}`);
  log("safeSpendable", `${Number(after.spendable.v) / 1e7} cXLM`);

  // Auditor view: the Safe's own auditor key opens the sender channel.
  const evs = await fetchEvents(client, { startLedger });
  const ev = evs.events.find((e) => e.txHash === sendHash && isDisclosableEvent(e));
  assert(ev, "transfer event");
  const audited = auditTransferSenderChannel(kSafe, ev);
  assert(audited.amount === 20_000_000n, "auditor amount");
  log("safeAuditorSees", `${Number(audited.amount) / 1e7} XLM sent, Safe balance after ${Number(audited.senderBalance) / 1e7}`);

  // (b) Selective disclosure, verified through Coffer's gateway.
  for (const [label, role] of [["dRecipient", "recipient"], ["dSender", "sender"]]) {
    const vkeys = generateRecipientKeys();
    const request = newDisclosureRequest(vkeys);
    let bundle;
    if (role === "recipient") bundle = await proveRecipientDisclosure({ keys: wKeys, event: ev, request, prover: provers.dR });
    else {
      const o = await proveSenderDisclosure({ keys: safeKeys, event: ev, pvkB: recipient.viewingPublicKey, request, prover: provers.dS });
      assert(o.disclosable, "sender disclosable");
      bundle = o.bundle;
    }
    const res = await verifyDisclosure({ client, bundle, request, keys: vkeys, prover: bundle.circuitId === "disclose_recipient" ? provers.dR : provers.dS, pinnedVk: vk(bundle.circuitId) });
    assert(res.amount === 20_000_000n, `${label} amount`);
    log(label, `VERIFIED ${bundle.circuitId}: ${res.disclosingAccount.slice(0, 6)}… ${res.role} ${Number(res.amount) / 1e7} XLM in tx ${res.event.txHash.slice(0, 10)}…`);
    // A tampered bundle must fail.
    const bad = { ...bundle, vTildeDisc: "0x" + "1".padStart(64, "0") };
    let rejected = false;
    try { await verifyDisclosure({ client, bundle: bad, request, keys: vkeys, prover: bundle.circuitId === "disclose_recipient" ? provers.dR : provers.dS, pinnedVk: vk(bundle.circuitId) }); } catch { rejected = true; }
    assert(rejected, "tampered bundle rejected");
  }
  const list = await api(`/api/safes/${safe}/proposals`);
  log("queue", list.map((p) => `${p.kind}:${p.status}:${Object.keys(p.signatures).length}/2`).join(" "));
  console.log("\nE2E SAFE OK", JSON.stringify(out, null, 2));
} finally {
  await Promise.all(Object.values(provers).map((p) => p.destroy()));
}
