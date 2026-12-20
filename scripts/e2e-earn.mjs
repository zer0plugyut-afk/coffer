
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import {
  ChainClient, CircuitProver, H, MemoryStore, StateEngine, addressToField, buildRegisterWitness, buildTransferWitness, bytesToHex,
  deriveKeys, deriveSk, ecdh, encryptAmount, keypairSigner, pointToBytes, randomScalar, scalarMul, sep53Payload, skSigningMessage,
  submitDeposit, submitMerge, submitRegister, submitTransfer, toHex32,
} from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";

const dep = JSON.parse(fs.readFileSync("src/lib/deployment.json", "utf8"));
const E = dep.earn;
const PASS = Networks.TESTNET;
const RPC = "https://soroban-testnet.stellar.org";
const DATA = "/tmp/coffer-e2e-" + Date.now();
fs.mkdirSync(DATA, { recursive: true });

// 0. Ensure batcher registers on cXLM & cEARN first
function runWorker() {
  const out = execFileSync(process.execPath, ["scripts/earn-worker.mjs", "--once"], {
    env: { ...process.env, COFFER_DATA_DIR: DATA, COFFER_EARN_SECRETS_FILE: "/workspace/coffer-secrets/earn.json", EARN_BATCH_WINDOW_MS: "0" },
    encoding: "utf8",
  });
  console.log(out.trim());
}
runWorker();

// 1. Create and fund test user
const user = Keypair.random();
const pub = user.publicKey();
console.log("E2E user:", pub);
const fb = await fetch("https://friendbot.stellar.org?addr=" + pub);
if (!fb.ok) throw new Error("Friendbot failed");
const signer = keypairSigner(user.secret(), PASS);
const regProver = new CircuitProver(loadCircuit("register"));
const xferProver = new CircuitProver(loadCircuit("transfer"));

async function makeUserAcct(token) {
  const root = user.sign(Buffer.from(sep53Payload(skSigningMessage(token, pub))));
  const keys = deriveKeys(deriveSk(new Uint8Array(root), token, pub).sk, addressToField(token));
  const client = new ChainClient({ rpcUrl: RPC, networkPassphrase: PASS, contracts: { token, verifier: dep.verifier, auditor: dep.auditor } });
  const engine = new StateEngine({ client, store: new MemoryStore(), keys, address: pub, fromLedger: E.fromLedger });
  const wit = buildRegisterWitness(keys, pub);
  const { proof } = await regProver.prove(wit.inputs);
  await submitRegister(client, signer, pub, 0, wit, proof);
  await engine.sync();
  return { token, keys, client, engine };
}

const uXlm = await makeUserAcct(E.cDeposit);
const uBlend = await makeUserAcct(E.venues.blend.shareToken);
const uDfx = await makeUserAcct(E.venues.defindex.shareToken);
await regProver.destroy();

// Shield 25 XLM and merge
await submitDeposit(uXlm.client, signer, pub, pub, 250_000_000n);
await submitMerge(uXlm.client, signer, pub);
await uXlm.engine.sync();
console.log("User shielded & merged 25 cXLM");

const hex = (u) => bytesToHex(u).replace(/^0x/, "");
function seal(pvk, amount) {
  const r = randomScalar(), n = randomScalar(), s = ecdh(r, pvk);
  return { R: hex(pointToBytes(scalarMul(r, H))), c: toHex32(encryptAmount(amount, s, n)).replace(/^0x/, ""), n: toHex32(n).replace(/^0x/, "") };
}

async function sendPriv(A, to, amount) {
  let st = await A.engine.sync();
  if (st.receiving.v > 0n) { await submitMerge(A.client, signer, pub); st = await A.engine.sync(); }
  const sp = await A.engine.spendableForProof();
  const rec = await A.client.confidentialBalance(to), me = await A.client.confidentialBalance(pub);
  const [kAudR, kAudS] = await Promise.all([A.client.auditorKey(rec.auditorId), A.client.auditorKey(me.auditorId)]);
  const wit = buildTransferWitness({ keys: A.keys, v: sp.v, r: sp.r, amount, pvkB: rec.viewingPublicKey, kAudR, kAudS });
  const { proof } = await xferProver.prove(wit.inputs);
  const r = await submitTransfer(A.client, signer, pub, to, wit, proof);
  await A.engine.setSpendable(wit.next).catch(() => {});
  return r.hash;
}

const db = new DatabaseSync(path.join(DATA, "coffer.sqlite"));
function insertReq(venue, kind, txHash, amount, keys) {
  const now = Date.now();
  const id = "er_" + venue + "_" + kind + "_" + now.toString(36);
  db.prepare("INSERT INTO earn_requests (id, venue, kind, user, tx_hash, seal, status, steps, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(id, venue, kind, pub, txHash, JSON.stringify(seal(keys.PVK, amount)), "submitted", JSON.stringify([{ s: "submitted", at: now, tx: txHash }]), now, now);
  return id;
}

// 2. Deposit 10 cXLM into Blend AND 10 cXLM into DeFindex
const blendDepPrivTx = await sendPriv(uXlm, E.batcher, 100_000_000n);
const idBlendDep = insertReq("blend", "deposit", blendDepPrivTx, 100_000_000n, uXlm.keys);
const dfDepPrivTx = await sendPriv(uXlm, E.batcher, 100_000_000n);
const idDfDep = insertReq("defindex", "deposit", dfDepPrivTx, 100_000_000n, uXlm.keys);
console.log("Submitted private deposits -> Blend:", blendDepPrivTx, "DeFindex:", dfDepPrivTx);

runWorker();

const depRows = db.prepare("SELECT id, venue, status, payout, payout_tx, steps FROM earn_requests WHERE id IN (?, ?)").all(idBlendDep, idDfDep);
console.log("=== DEPOSIT RESULTS ===");
for (const r of depRows) console.log(r.venue, r.status, "payout:", r.payout, "payoutTx:", r.payout_tx, "steps:", r.steps);

// 3. Redeem half cEARN from BOTH Blend and DeFindex
const blendShares = BigInt(depRows.find(r => r.venue === "blend").payout) / 2n;
const dfShares = BigInt(depRows.find(r => r.venue === "defindex").payout) / 2n;

const blendRedPrivTx = await sendPriv(uBlend, E.batcher, blendShares);
const idBlendRed = insertReq("blend", "redeem", blendRedPrivTx, blendShares, uBlend.keys);
const dfRedPrivTx = await sendPriv(uDfx, E.batcher, dfShares);
const idDfRed = insertReq("defindex", "redeem", dfRedPrivTx, dfShares, uDfx.keys);
console.log("Submitted private redeems -> Blend:", blendRedPrivTx, "DeFindex:", dfRedPrivTx);

runWorker();

const redRows = db.prepare("SELECT id, venue, status, payout, payout_tx, steps FROM earn_requests WHERE id IN (?, ?)").all(idBlendRed, idDfRed);
console.log("=== REDEEM RESULTS ===");
for (const r of redRows) console.log(r.venue, r.status, "payout:", r.payout, "payoutTx:", r.payout_tx, "steps:", r.steps);

await xferProver.destroy();
