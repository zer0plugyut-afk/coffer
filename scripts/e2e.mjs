/**
 * Coffer end-to-end check on Stellar Testnet (no secrets stored: fresh Friendbot accounts each run).
 *
 *   register(A) · register(B) → deposit(A) → merge(A) → confidential_transfer(A→B) → merge(B) → withdraw(B)
 *
 * RPC_URL defaults to the public testnet RPC; point it at Coffer's proxy (e.g. http://localhost:3088/api/rpc)
 * to run the same flow through the app's backend. Usage: node scripts/e2e.mjs
 */
import { Keypair, Networks } from "@stellar/stellar-sdk";
import {
  ChainClient, CircuitProver, MemoryStore, StateEngine, addressToField,
  buildRegisterWitness, buildTransferWitness, buildWithdrawWitness, deriveKeys, keypairSigner, randomScalar,
  submitDeposit, submitMerge, submitRegister, submitTransfer, submitWithdraw,
} from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";

const RPC_URL = process.env.RPC_URL || "https://soroban-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const C = {
  token: "CA642WUED6PACAQGVKSXND3DRSXGR7DP2L7TRHZORPWEPNRVGGN4L4ED",
  verifier: "CAN45PFA5CVUCU3JB77IE2JNWNTRCDWMRNG55U452L3N2IOCAGOLTUVQ",
  auditor: "CBQZRK72Y6KJ5DR4CUHKLHMHIKBMOZNSYTWHRUQPEXA35PRCBMSPBZTW",
};
const AUDITOR_ID = 0;
const DEPOSIT = 50_000_000n; // 5 XLM in stroops
const SEND = 20_000_000n; // 2 XLM
const hashes = {};

async function fund(pub) {
  const r = await fetch(`https://friendbot.stellar.org/?addr=${pub}`);
  if (!r.ok && r.status !== 400) throw new Error(`friendbot ${r.status}`);
}
const assert = (c, m) => { if (!c) throw new Error(m); };

const client = new ChainClient({ rpcUrl: RPC_URL, networkPassphrase: PASSPHRASE, contracts: C });
const { sequence } = await client.server.getLatestLedger();
const fromLedger = sequence - 5;
const addrF = addressToField(C.token);
const kAud = await client.auditorKey(AUDITOR_ID);
const provers = { register: new CircuitProver(loadCircuit("register")), transfer: new CircuitProver(loadCircuit("transfer")), withdraw: new CircuitProver(loadCircuit("withdraw")) };

try {
  const mk = async (label) => {
    const kp = Keypair.random();
    await fund(kp.publicKey());
    const keys = deriveKeys(randomScalar(), addrF);
    const engine = new StateEngine({ client, store: new MemoryStore(), keys, address: kp.publicKey(), fromLedger });
    console.log(`${label}: ${kp.publicKey()}`);
    return { kp, keys, engine, signer: keypairSigner(kp.secret(), PASSPHRASE), addr: kp.publicKey() };
  };
  const a = await mk("A"), b = await mk("B");

  for (const [n, x] of [["registerA", a], ["registerB", b]]) {
    const w = buildRegisterWitness(x.keys, x.addr);
    const t = Date.now();
    const { proof } = await provers.register.prove(w.inputs);
    const r = await submitRegister(client, x.signer, x.addr, AUDITOR_ID, w, proof);
    hashes[n] = r.hash; console.log(`${n} ${r.hash} (proof ${Date.now() - t}ms)`);
  }
  hashes.deposit = (await submitDeposit(client, a.signer, a.addr, a.addr, DEPOSIT)).hash; console.log(`deposit ${hashes.deposit}`);
  hashes.mergeA = (await submitMerge(client, a.signer, a.addr)).hash; console.log(`mergeA ${hashes.mergeA}`);
  let s = await a.engine.sync(); assert(s.spendable.v === DEPOSIT, `A spendable ${s.spendable.v}`);

  {
    const { v, r } = await a.engine.spendableForProof();
    const recipient = await client.confidentialBalance(b.addr);
    const w = buildTransferWitness({ keys: a.keys, v, r, amount: SEND, pvkB: recipient.viewingPublicKey, kAudR: kAud, kAudS: kAud });
    const t = Date.now();
    const { proof } = await provers.transfer.prove(w.inputs);
    hashes.transfer = (await submitTransfer(client, a.signer, a.addr, b.addr, w, proof)).hash;
    console.log(`transfer ${hashes.transfer} (proof ${Date.now() - t}ms)`);
  }
  s = await a.engine.sync(); assert(s.spendable.v === DEPOSIT - SEND, `A spendable ${s.spendable.v}`);
  let sb = await b.engine.sync(); assert(sb.receiving.v === SEND, `B receiving ${sb.receiving.v}`);
  hashes.mergeB = (await submitMerge(client, b.signer, b.addr)).hash; console.log(`mergeB ${hashes.mergeB}`);
  await b.engine.sync();
  {
    const { v, r } = await b.engine.spendableForProof();
    const w = buildWithdrawWitness({ keys: b.keys, v, r, amount: SEND, kAudS: kAud });
    const t = Date.now();
    const { proof } = await provers.withdraw.prove(w.inputs);
    hashes.withdraw = (await submitWithdraw(client, b.signer, b.addr, b.addr, SEND, w, proof)).hash;
    console.log(`withdraw ${hashes.withdraw} (proof ${Date.now() - t}ms)`);
  }
  sb = await b.engine.sync(); assert(sb.spendable.v === 0n, `B spendable ${sb.spendable.v}`);
  console.log("\nE2E OK", JSON.stringify(hashes, null, 2));
} finally {
  await Promise.all(Object.values(provers).map((p) => p.destroy()));
}
