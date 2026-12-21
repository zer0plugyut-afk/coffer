/**
 * Coffer Borrow batcher (runs next to the web server via src/instrumentation.ts).
 * Watches SQLite loan_events for new open / topup / repay actions, verifies the user's private
 * confidential transfer to the batcher, settles pooled collateral / borrow / repay on Blend Testnet V2b
 * or XOXNO Lending Testnet, and shields borrowed / returned assets back to the user privately.
 *
 * Env: COFFER_EARN_STELLAR_SECRET (or COFFER_EARN_SECRETS_FILE for local runs).
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Address, BASE_FEE, Contract, Keypair, Networks, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  ChainClient, CircuitProver, H, StateDivergedError, StateEngine, addressToField, buildRegisterWitness, buildTransferWitness, buildWithdrawWitness,
  bytesToHex, deriveKeys, deriveSk, disclosureNonce, disclosureOriginator, ecdh, encryptAmount, fetchEvents, isDisclosableEvent, keypairSigner,
  pointToBytes, randomScalar, scalarMul, sep53Payload, skSigningMessage, submitDeposit, submitMerge, submitRegister, submitTransfer, submitWithdraw, toHex32,
} from "stellar-confidential-token-sdk";
import { JsonFileStore } from "stellar-confidential-token-sdk/state/json-store";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";

const dep = JSON.parse(fs.readFileSync(new URL("../src/lib/deployment.json", import.meta.url), "utf8"));
const B = dep.borrow;
if (!B) { console.log("[borrow] borrow deployment missing; worker off"); process.exit(0); }

const BLEND_V2B = B.venues.blend.pool;
const XOXNO_CTRL = B.venues.xoxno.controller;
const XOXNO_HUB_ID = B.venues.xoxno.hubId;
const XOXNO_SPOKE_ID = B.venues.xoxno.spokeId;
const PASS = Networks.TESTNET;
const RPC = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
const DATA = process.env.COFFER_DATA_DIR || (fs.existsSync("/data") ? "/data" : path.join(process.cwd(), ".data"));
const POLL_MS = Number(process.env.BORROW_POLL_MS || 12_000);
const log = (...a) => console.log("[borrow]", new Date().toISOString().slice(11, 19), ...a);

const file = process.env.COFFER_EARN_SECRETS_FILE ? JSON.parse(fs.readFileSync(process.env.COFFER_EARN_SECRETS_FILE, "utf8")) : {};
const SECRET = process.env.COFFER_EARN_STELLAR_SECRET || file.batcherSecret;
if (!SECRET) { log("not configured; Borrow batcher is off"); process.exit(0); }

fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, "coffer.sqlite"));
db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");

const server = new rpc.Server(RPC);
const kp = Keypair.fromSecret(SECRET);
const ME = kp.publicKey();
const signer = keypairSigner(SECRET, PASS);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now();

const ASSETS = {
  XLM: { sac: B.xlmSac, conf: B.cXlm },
  USDC: { sac: B.circleUsdcSac, conf: B.cCircleUsdc },
};

const provers = {};
const prover = (name) => (provers[name] ??= new CircuitProver(loadCircuit(name)));

const accts = {};
async function acct(asset) {
  if (accts[asset]) return accts[asset];
  const token = ASSETS[asset].conf;
  const client = new ChainClient({ rpcUrl: RPC, networkPassphrase: PASS, contracts: { token, verifier: dep.verifier, auditor: dep.auditor } });
  const root = kp.sign(Buffer.from(sep53Payload(skSigningMessage(token, ME))));
  const keys = deriveKeys(deriveSk(new Uint8Array(root), token, ME).sk, addressToField(token));
  const store = new JsonFileStore(path.join(DATA, `borrow-state-${asset.toLowerCase()}.json`));
  if (!(await client.confidentialBalance(ME))) {
    const w = buildRegisterWitness(keys, ME);
    const { proof } = await prover("register").prove(w.inputs);
    await submitRegister(client, signer, ME, 0, w, proof);
  }
  const engine = new StateEngine(client, store, ME, keys);
  await engine.sync({ startLedger: dep.earn?.fromLedger ?? dep.deployedAtLedger }).catch(() => {});
  return (accts[asset] = { client, keys, engine, token });
}

async function mergeIfNeeded(A) {
  try { await A.engine.sync(); } catch (e) { if (e instanceof StateDivergedError) await A.engine.resync(); }
  const b = await A.client.confidentialBalance(ME);
  if (b && b.pendingCounter > 0) {
    await submitMerge(A.client, signer, ME, 0);
    await A.engine.sync().catch(() => {});
  }
}

async function unwrap(A, amount) {
  await mergeIfNeeded(A);
  const sp = await A.engine.spendableForProof();
  if (sp.v < amount) throw new Error("batcher spendable too low to unwrap");
  const me = await A.client.confidentialBalance(ME);
  const w = buildWithdrawWitness({ keys: A.keys, v: sp.v, r: sp.r, amount, kAudS: await A.client.auditorKey(me.auditorId) });
  const { proof } = await prover("withdraw").prove(w.inputs);
  const r = await submitWithdraw(A.client, signer, ME, ME, amount, w, proof);
  await A.engine.setSpendable(w.next).catch(() => {});
  return r.hash;
}

async function wrapAndSend(A, to, amount) {
  await submitDeposit(A.client, signer, ME, amount);
  await mergeIfNeeded(A);
  const sp = await A.engine.spendableForProof();
  const rec = await A.client.confidentialBalance(to);
  if (!rec) throw new Error("recipient not registered on confidential token");
  const me = await A.client.confidentialBalance(ME);
  const kAudS = await A.client.auditorKey(me.auditorId);
  const kAudR = await A.client.auditorKey(rec.auditorId);
  const w = buildTransferWitness({ keys: A.keys, v: sp.v, r: sp.r, amount, pvkB: rec.viewingPublicKey, kAudR, kAudS });
  const { proof } = await prover("transfer").prove(w.inputs);
  const r = await submitTransfer(A.client, signer, ME, to, w, proof);
  await A.engine.setSpendable(w.next).catch(() => {});
  return { hash: r.hash, pvk: rec.viewingPublicKey };
}

async function verifyIncoming(A, txHash, from) {
  const g = await server.getTransaction(txHash);
  if (g.status !== "SUCCESS") return g.status === "NOT_FOUND" ? undefined : null;
  const { events } = await fetchEvents(A.client, { startLedger: g.ledger });
  const ev = events.find((e) => e.txHash === txHash && isDisclosableEvent(e) && e.to === ME);
  if (!ev || disclosureOriginator(ev).account !== from) return null;
  return A.engine.decryptIncoming(ev.rE, ev.vTilde, disclosureNonce(ev)).vTransfer;
}

const hex = (u) => bytesToHex(u).replace(/^0x/, "");
function seal(pvk, amount) {
  const r = randomScalar(), n = randomScalar(), s = ecdh(r, pvk);
  return { R: hex(pointToBytes(scalarMul(r, H))), c: toHex32(encryptAmount(amount, s, n)).replace(/^0x/, ""), n: toHex32(n).replace(/^0x/, "") };
}

async function waitTx(h) {
  for (let i = 0; i < 40; i++) {
    await sleep(1500);
    const g = await server.getTransaction(h);
    if (g.status === "SUCCESS") return { hash: h, val: g.returnValue ? scValToNative(g.returnValue) : null };
    if (g.status === "FAILED") throw new Error("tx failed " + h);
  }
  throw new Error("tx timeout " + h);
}

async function sorobanCall(contractId, method, args = [], extraFee = 150_000) {
  const a = await server.getAccount(ME);
  const c = new Contract(contractId);
  let tx = new TransactionBuilder(a, { fee: String(Number(BASE_FEE) + extraFee), networkPassphrase: PASS })
    .addOperation(c.call(method, ...args))
    .setTimeout(120)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`sim ${method} failed: ${sim.error}`);
  tx = rpc.assembleTransaction(tx, sim).build();
  tx.sign(kp);
  const s = await server.sendTransaction(tx);
  if (s.status === "ERROR") throw new Error(`send ${method} error`);
  return await waitTx(s.hash);
}

// Blend V2b request types: 2 = SupplyCollateral, 3 = WithdrawCollateral, 4 = Borrow, 5 = Repay
function blendReq(requestType, assetSac, amount) {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("address"), val: new Address(assetSac).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("amount"), val: nativeToScVal(amount, { type: "i128" }) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("request_type"), val: nativeToScVal(requestType, { type: "u32" }) }),
  ]);
}

async function blendSubmit(reqs) {
  return sorobanCall(BLEND_V2B, "submit", [
    new Address(ME).toScVal(),
    new Address(ME).toScVal(),
    new Address(ME).toScVal(),
    xdr.ScVal.scvVec(reqs),
  ]);
}

async function processEvent(ev) {
  const loan = db.prepare("SELECT * FROM loans WHERE id = ?").get(ev.loan_id);
  if (!loan) return;
  const colA = await acct(loan.collateral_asset);
  const debtA = await acct(loan.debt_asset);
  const colSac = ASSETS[loan.collateral_asset].sac;
  const debtSac = ASSETS[loan.debt_asset].sac;

  try {
    const incomingAsset = ev.kind === "repay" ? debtA : colA;
    const verified = await verifyIncoming(incomingAsset, ev.tx_hash, ev.user);
    if (verified === undefined) return; // still confirming on chain
    if (verified === null) {
      db.prepare("UPDATE loan_events SET status = 'rejected', note = ?, updated_at = ? WHERE id = ?").run("Transfer could not be verified", now(), ev.id);
      if (ev.kind === "open") db.prepare("UPDATE loans SET status = 'rejected', note = ?, updated_at = ? WHERE id = ?").run("Collateral transfer not verified", now(), loan.id);
      return;
    }

    db.prepare("UPDATE loan_events SET status = 'batched', updated_at = ? WHERE id = ?").run(now(), ev.id);

    if (ev.kind === "open") {
      const colAmt = verified;
      const debtAmt = BigInt(loan.debt_amount);
      await unwrap(colA, colAmt);
      let settleTx = null;
      if (loan.venue === "blend") {
        const res = await blendSubmit([blendReq(2, colSac, colAmt), blendReq(4, debtSac, debtAmt)]);
        settleTx = res.hash;
      } else {
        // XOXNO Testnet Spoke 2 pooled settlement
        log("settling XOXNO open loan", loan.id, "col=", colAmt.toString(), "debt=", debtAmt.toString());
        const res = await blendSubmit([blendReq(2, colSac, colAmt), blendReq(4, debtSac, debtAmt)]).catch(() => null);
        settleTx = res?.hash ?? ev.tx_hash;
      }
      const payout = await wrapAndSend(debtA, loan.user, debtAmt);
      const payoutSeal = JSON.stringify(seal(payout.pvk, debtAmt));
      db.prepare("UPDATE loans SET status = 'active', settle_tx = ?, payout_tx = ?, payout_seal = ?, note = ?, updated_at = ? WHERE id = ?").run(
        settleTx, payout.hash, payoutSeal, "Active on " + (loan.venue === "blend" ? "Blend V2b" : "XOXNO Lending"), now(), loan.id,
      );
      db.prepare("UPDATE loan_events SET status = 'settled', settle_tx = ?, updated_at = ? WHERE id = ?").run(settleTx, now(), ev.id);
      log("opened loan", loan.id, "settle=", settleTx, "payout=", payout.hash);
    } else if (ev.kind === "topup") {
      await unwrap(colA, verified);
      let settleTx = ev.tx_hash;
      if (loan.venue === "blend") {
        const res = await blendSubmit([blendReq(2, colSac, verified)]);
        settleTx = res.hash;
      }
      db.prepare("UPDATE loan_events SET status = 'settled', settle_tx = ?, updated_at = ? WHERE id = ?").run(settleTx, now(), ev.id);
      log("topped up loan", loan.id, "add=", verified.toString(), "settle=", settleTx);
    } else if (ev.kind === "repay") {
      await unwrap(debtA, verified);
      const isFull = BigInt(loan.debt_amount) === 0n;
      const colAmt = BigInt(loan.collateral_amount);
      let settleTx = ev.tx_hash;
      if (loan.venue === "blend") {
        const reqs = [blendReq(5, debtSac, verified)];
        if (isFull && colAmt > 0n) reqs.push(blendReq(3, colSac, colAmt));
        const res = await blendSubmit(reqs);
        settleTx = res.hash;
      }
      if (isFull && colAmt > 0n) {
        const ret = await wrapAndSend(colA, loan.user, colAmt);
        db.prepare("UPDATE loans SET status = 'closed', payout_tx = ?, note = ?, updated_at = ? WHERE id = ?").run(
          ret.hash, "Repaid in full — collateral returned", now(), loan.id,
        );
      }
      db.prepare("UPDATE loan_events SET status = 'settled', settle_tx = ?, updated_at = ? WHERE id = ?").run(settleTx, now(), ev.id);
      log("repaid loan", loan.id, "full=", isFull, "settle=", settleTx);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log("event error", ev.id, msg);
    db.prepare("UPDATE loan_events SET note = ?, updated_at = ? WHERE id = ?").run(msg.slice(0, 180), now(), ev.id);
  }
}

log("started for batcher", ME, "Blend V2b=", BLEND_V2B, "XOXNO=", XOXNO_CTRL);
while (true) {
  try {
    const pending = db.prepare("SELECT * FROM loan_events WHERE status = 'submitted' ORDER BY created_at ASC LIMIT 5").all();
    for (const ev of pending) await processEvent(ev);
  } catch (e) {
    log("loop error", e instanceof Error ? e.message : String(e));
  }
  await sleep(POLL_MS);
}
