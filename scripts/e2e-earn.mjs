/**
 * End-to-end test of Coffer Earn against a running Coffer (default: the live app) with a Testnet test wallet:
 *   trustline -> faucet -> wrap (shield) -> private deposit -> batch -> unwrap -> Tidepool bridge -> Morpho vault ->
 *   cEARN shares -> private withdraw -> redeem -> bridge back -> private USDC.
 *   node scripts/e2e-earn.mjs [baseUrl]
 * The test wallet is kept in ../coffer-secrets/earn-test.json; results go to ../coffer-secrets/earn-e2e.json.
 */
import fs from "node:fs";
import { Asset, BASE_FEE, Horizon, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import {
  ChainClient, CircuitProver, MemoryStore, StateEngine, addressToField, buildRegisterWitness, buildTransferWitness, deriveKeys, deriveSk, keypairSigner,
  sep53Payload, skSigningMessage, submitDeposit, submitMerge, submitRegister, submitTransfer,
} from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { openSealed, sealAmount } from "../src/lib/swap-core.ts";
import { earnMessagePayload } from "../src/lib/earn-core.ts";

const BASE = process.argv[2] || "https://coffer-production-3f30a51f.up.railway.app";
const RPC = "https://soroban-testnet.stellar.org", PASS = Networks.TESTNET;
const dep = JSON.parse(fs.readFileSync(new URL("../src/lib/deployment.json", import.meta.url), "utf8"));
const E = dep.earn;
const SECRETS = process.env.COFFER_SECRETS_DIR || new URL("../../coffer-secrets/", import.meta.url).pathname;
const hz = new Horizon.Server("https://horizon-testnet.stellar.org");
const out = { base: BASE, txs: {} };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const save = () => fs.writeFileSync(SECRETS + "earn-e2e.json", JSON.stringify(out, null, 2));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (u) => Buffer.from(u).toString("hex");

const wf = SECRETS + "earn-test.json";
const w = fs.existsSync(wf) ? JSON.parse(fs.readFileSync(wf, "utf8")) : { secret: Keypair.random().secret() };
fs.writeFileSync(wf, JSON.stringify(w), { mode: 0o600 });
const kp = Keypair.fromSecret(w.secret), ME = kp.publicKey(), signer = keypairSigner(w.secret, PASS);
out.user = ME;

const acct = (token) => {
  const root = kp.sign(Buffer.from(sep53Payload(skSigningMessage(token, ME))));
  const keys = deriveKeys(deriveSk(new Uint8Array(root), token, ME).sk, addressToField(token));
  const client = new ChainClient({ rpcUrl: RPC, networkPassphrase: PASS, contracts: { token, verifier: dep.verifier, auditor: dep.auditor } });
  return { token, keys, client, engine: new StateEngine({ client, store: new MemoryStore(), keys, address: ME, fromLedger: E.fromLedger }) };
};
const U = acct(E.cUsdc), S = acct(E.cEarn);

async function api(p, body) {
  const r = await fetch(BASE + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json();
  if (!r.ok) throw new Error(p + " " + r.status + " " + j.error);
  return j;
}
async function transfer(A, to, amount) {
  let st = await A.engine.sync();
  if (st.receiving.v > 0n) { await submitMerge(A.client, signer, ME); st = await A.engine.sync(); }
  const sp = await A.engine.spendableForProof();
  const rec = await A.client.confidentialBalance(to), me = await A.client.confidentialBalance(ME);
  const [kAudR, kAudS] = await Promise.all([A.client.auditorKey(rec.auditorId), A.client.auditorKey(me.auditorId)]);
  const wit = buildTransferWitness({ keys: A.keys, v: sp.v, r: sp.r, amount, pvkB: rec.viewingPublicKey, kAudR, kAudS });
  const p = new CircuitProver(loadCircuit("transfer"));
  const { proof } = await p.prove(wit.inputs); await p.destroy();
  return (await submitTransfer(A.client, signer, ME, to, wit, proof)).hash;
}
async function submit(kind, A, txHash, amount) {
  const ts = Date.now();
  const sig = hex(kp.sign(Buffer.from(earnMessagePayload(kind, txHash, ts))));
  return api("/api/earn", { kind, user: ME, txHash, seal: sealAmount(A.keys.PVK, amount), ts, sig });
}
async function waitDone(id, label) {
  let last = "";
  for (let i = 0; i < 180; i++) {
    const j = await api("/api/earn?address=" + ME);
    const r = j.requests.find((x) => x.id === id);
    if (r.status !== last) { last = r.status; log(label, "->", r.status, r.note ?? ""); }
    if (r.status === "done") return r;
    if (r.status === "rejected") throw new Error(label + " rejected: " + r.note);
    await sleep(5000);
  }
  throw new Error(label + " timed out at " + last);
}

try {
  try { await hz.loadAccount(ME); } catch { if (!(await fetch("https://friendbot.stellar.org/?addr=" + ME)).ok) throw new Error("friendbot"); log("funded", ME); }
  const a = await hz.loadAccount(ME);
  if (!a.balances.some((b) => b.asset_code === "USDC" && b.asset_issuer === E.usdcIssuer)) {
    const tx = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(Operation.changeTrust({ asset: new Asset("USDC", E.usdcIssuer) })).setTimeout(60).build();
    tx.sign(kp); out.txs.trustline = (await hz.submitTransaction(tx)).hash; log("trustline", out.txs.trustline);
  }
  const f = await api("/api/earn/faucet", { address: ME }).catch((e) => ({ error: e.message }));
  out.txs.faucet = f.hash ?? f.error; log("faucet", out.txs.faucet);
  for (const A of [U, S]) if (!(await A.client.confidentialBalance(ME))) {
    const wit = buildRegisterWitness(A.keys, ME); const p = new CircuitProver(loadCircuit("register"));
    const { proof } = await p.prove(wit.inputs); await p.destroy();
    out.txs["register_" + A.token.slice(0, 5)] = (await submitRegister(A.client, signer, ME, 0, wit, proof)).hash; log("registered", A.token.slice(0, 6));
  }
  const AMT = 10_0000000n;
  out.txs.wrap = (await submitDeposit(U.client, signer, ME, ME, AMT)).hash; log("wrapped 10 USDC", out.txs.wrap);
  out.txs.deposit = await transfer(U, E.batcher, AMT); log("private deposit", out.txs.deposit); save();
  const req = await submit("deposit", U, out.txs.deposit, AMT);
  const done = await waitDone(req.id, "deposit");
  out.deposit = { steps: done.steps, shares: openSealed(S.keys.vk, done.payoutSeal)?.toString(), payoutTx: done.payoutTx }; save();
  log("shares received (cEARN units):", out.deposit.shares);
  const shares = BigInt(out.deposit.shares);
  await sleep(8000);
  out.txs.redeem = await transfer(S, E.batcher, shares); log("private withdraw request", out.txs.redeem); save();
  const rq = await submit("redeem", S, out.txs.redeem, shares);
  const rd = await waitDone(rq.id, "redeem");
  out.redeem = { steps: rd.steps, usdc: openSealed(U.keys.vk, rd.payoutSeal)?.toString(), payoutTx: rd.payoutTx };
  const st = await U.engine.sync();
  out.final = { cUsdcSpendable: st.spendable.v.toString(), cUsdcPending: st.receiving.v.toString() };
  log("USDC back (stroops):", out.redeem.usdc, out.final);
  const j = await api("/api/earn?address=" + ME);
  out.stats = j.stats; out.batches = j.batches.slice(0, 4);
  out.leak = JSON.stringify(j).includes('"amount"') || JSON.stringify(j).includes('"payout"');
} catch (e) { out.error = String(e?.stack || e); log("ERROR", out.error); }
finally { save(); }
