/**
 * Coffer Borrow batcher (runs next to the web server via src/instrumentation.ts).
 * Watches SQLite loan_events for new open / topup / repay actions, verifies the user's private
 * confidential transfer to the batcher, settles pooled collateral / borrow / repay on Blend Testnet v2.1
 * (Blend loans opened before the v2.1 switch stay on Blend Testnet V2b) or XOXNO Lending Testnet, and shields borrowed / returned assets back to the user privately.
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

const BLEND_POOL = B.venues.blend.pool;
const LEGACY_BLEND = B.legacyBlend ?? null;
const XOXNO_CTRL = B.venues.xoxno.controller;
const PASS = Networks.TESTNET;
const RPC = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
const DATA = process.env.COFFER_DATA_DIR || (fs.existsSync("/data") ? "/data" : path.join(process.cwd(), ".data"));
const POLL_MS = Number(process.env.BORROW_POLL_MS || 10_000);
const log = (...a) => console.log("[borrow]", new Date().toISOString().slice(11, 19), ...a);

const file = process.env.COFFER_EARN_SECRETS_FILE ? JSON.parse(fs.readFileSync(process.env.COFFER_EARN_SECRETS_FILE, "utf8")) : {};
const SECRET = process.env.COFFER_EARN_STELLAR_SECRET || file.batcherSecret;
if (!SECRET) { log("not configured; Borrow batcher is off"); process.exit(0); }

fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, "coffer.sqlite"));
db.exec("PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL;");
db.exec(`
  CREATE TABLE IF NOT EXISTS loans (
    id TEXT PRIMARY KEY, venue TEXT NOT NULL, user TEXT NOT NULL,
    collateral_asset TEXT NOT NULL, debt_asset TEXT NOT NULL,
    collateral_amount TEXT NOT NULL, debt_amount TEXT NOT NULL,
    collateral_seal TEXT, debt_seal TEXT, payout_seal TEXT,
    open_tx TEXT NOT NULL UNIQUE, settle_tx TEXT, payout_tx TEXT,
    status TEXT NOT NULL, note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS loan_events (
    id TEXT PRIMARY KEY, loan_id TEXT NOT NULL, kind TEXT NOT NULL, user TEXT NOT NULL,
    tx_hash TEXT NOT NULL UNIQUE, amount TEXT NOT NULL, seal TEXT,
    status TEXT NOT NULL, settle_tx TEXT, note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
`);

const server = new rpc.Server(RPC);
const kp = Keypair.fromSecret(SECRET);
const ME = kp.publicKey();
const signer = keypairSigner(SECRET, PASS);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => Date.now();

// Blend v2.1 uses Blend's own Testnet USDC; XOXNO Lending (and pre-switch Blend V2b loans) use Circle Testnet USDC.
const assetFor = (venue, asset) => {
  if (asset === "XLM") return { key: "XLM", sac: B.xlmSac, conf: B.cXlm };
  if (venue === "blend") return { key: "BLEND_USDC", sac: B.blendUsdcSac, conf: B.cBlendUsdc };
  return { key: "CIRCLE_USDC", sac: B.circleUsdcSac, conf: B.cCircleUsdc };
};
const isLegacyBlendLoan = (loan) => loan.venue === "blend" && !!LEGACY_BLEND && Number(loan.created_at) < Number(LEGACY_BLEND.before);

const provers = {};
const prover = (name) => (provers[name] ??= new CircuitProver(loadCircuit(name)));

const accts = {};
async function acct(info) {
  const asset = info.key;
  if (accts[asset]) return accts[asset];
  const token = info.conf;
  const client = new ChainClient({ rpcUrl: RPC, networkPassphrase: PASS, contracts: { token, verifier: dep.verifier, auditor: dep.auditor } });
  const root = kp.sign(Buffer.from(sep53Payload(skSigningMessage(token, ME))));
  const keys = deriveKeys(deriveSk(new Uint8Array(root), token, ME).sk, addressToField(token));
  const store = new JsonFileStore(path.join(DATA, `borrow-state-${asset.toLowerCase()}.json`));
  if (!(await client.confidentialBalance(ME))) {
    const w = buildRegisterWitness(keys, ME);
    const { proof } = await prover("register").prove(w.inputs);
    await submitRegister(client, signer, ME, 0, w, proof);
  }
  const engine = new StateEngine({
    client,
    store,
    keys,
    address: ME,
    fromLedger: dep.earn?.fromLedger ?? dep.deployedAtLedger,
  });
  await sync(engine).catch(() => {});
  return (accts[asset] = { client, keys, engine, token });
}

async function sync(engine) {
  try {
    return await engine.sync();
  } catch (e) {
    if (e instanceof StateDivergedError && e.report?.spendableOk) return engine.current();
    throw e;
  }
}

async function mergeIfNeeded(A) {
  const st = await sync(A.engine);
  if (st.receiving.v > 0n) {
    await submitMerge(A.client, signer, ME);
    await sync(A.engine);
  }
}

async function unwrap(A, amount) {
  await mergeIfNeeded(A);
  const sp = await A.engine.spendableForProof();
  if (sp.v < amount) throw new Error(`batcher spendable (${sp.v}) too low to unwrap ${amount}`);
  const me = await A.client.confidentialBalance(ME);
  const w = buildWithdrawWitness({ keys: A.keys, v: sp.v, r: sp.r, amount, kAudS: await A.client.auditorKey(me.auditorId) });
  const { proof } = await prover("withdraw").prove(w.inputs);
  const r = await submitWithdraw(A.client, signer, ME, ME, amount, w, proof);
  await A.engine.setSpendable(w.next).catch(() => {});
  return r.hash;
}

async function wrapAndSend(A, to, amount) {
  const rec = await A.client.confidentialBalance(to);
  if (!rec) throw new Error("Set up this loan's cUSDC in Assets or Borrow to receive your encrypted loan");
  await mergeIfNeeded(A);
  let sp = await A.engine.spendableForProof();
  if (sp.v < amount) {
    const need = amount - sp.v;
    await submitDeposit(A.client, signer, ME, ME, need);
    await mergeIfNeeded(A);
    sp = await A.engine.spendableForProof();
  }
  if (sp.v < amount) throw new Error(`batcher spendable (${sp.v}) too low to send ${amount}`);
  const me = await A.client.confidentialBalance(ME);
  const [kAudS, kAudR] = await Promise.all([A.client.auditorKey(me.auditorId), A.client.auditorKey(rec.auditorId)]);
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

// Blend request types: 2 = SupplyCollateral, 3 = WithdrawCollateral, 4 = Borrow, 5 = Repay
function blendReq(requestType, assetSac, amount) {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("address"), val: new Address(assetSac).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("amount"), val: nativeToScVal(amount, { type: "i128" }) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("request_type"), val: nativeToScVal(requestType, { type: "u32" }) }),
  ]);
}

async function blendSubmit(pool, reqs) {
  return sorobanCall(pool, "submit", [
    new Address(ME).toScVal(),
    new Address(ME).toScVal(),
    new Address(ME).toScVal(),
    xdr.ScVal.scvVec(reqs),
  ]);
}

// XOXNO Lending controller: supply(caller, account_id, spoke_id, assets) -> account_id; borrow / repay / withdraw take
// account_id and Vec<(HubAssetKey, i128)>. All Coffer XOXNO positions live in one pooled account owned by the batcher.
const XOXNO = B.venues.xoxno;
const hubKey = (sac) =>
  xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("asset"), val: new Address(sac).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("hub_id"), val: nativeToScVal(XOXNO.hubId, { type: "u32" }) }),
  ]);
const hubAmount = (sac, amount) => xdr.ScVal.scvVec([xdr.ScVal.scvVec([hubKey(sac), nativeToScVal(amount, { type: "i128" })])]);

async function xoxnoRead(method, args) {
  const a = await server.getAccount(ME);
  const tx = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(new Contract(XOXNO_CTRL).call(method, ...args)).setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) throw new Error(`read ${method} failed`);
  return scValToNative(sim.result.retval);
}

async function xoxnoAccountId() {
  const row = db.prepare("SELECT v FROM meta WHERE k = 'borrow_xoxno_account'").get();
  if (!row) return 0n;
  const id = BigInt(row.v);
  try {
    await xoxnoRead("get_account_attributes", [nativeToScVal(id, { type: "u64" })]);
    return id;
  } catch {
    return 0n;
  }
}

function metaGet(k) {
  return db.prepare("SELECT v FROM meta WHERE k = ?").get(k)?.v;
}
function metaSet(k, v) {
  db.prepare("INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, String(v));
}

async function xoxnoCollateral(sac) {
  const id = await xoxnoAccountId();
  if (id === 0n) return 0n;
  try {
    return BigInt(await xoxnoRead("get_collateral_amount", [nativeToScVal(id, { type: "u64" }), hubKey(sac)]));
  } catch {
    return 0n;
  }
}

// Remember an unwrap so a later venue failure does not unwrap the same collateral again.
async function unwrapOnce(A, amount, key, alreadyOnVenue) {
  if (metaGet(key)) return metaGet(key);
  try {
    const h = await unwrap(A, amount);
    metaSet(key, h);
    return h;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (alreadyOnVenue && msg.includes("too low to unwrap") && (await alreadyOnVenue())) {
      metaSet(key, "recovered");
      return "recovered";
    }
    throw e;
  }
}

async function xoxnoSupply(sac, amount) {
  const id = await xoxnoAccountId();
  const res = await sorobanCall(XOXNO_CTRL, "supply", [
    new Address(ME).toScVal(),
    nativeToScVal(id, { type: "u64" }),
    nativeToScVal(XOXNO.spokeId, { type: "u32" }),
    hubAmount(sac, amount),
  ]);
  const newId = BigInt(res.val ?? id);
  if (newId !== id) db.prepare("INSERT INTO meta (k, v) VALUES ('borrow_xoxno_account', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(newId.toString());
  return res;
}

async function xoxnoCall(method, sac, amount) {
  const id = await xoxnoAccountId();
  if (id === 0n) throw new Error("XOXNO position account is not set up yet");
  const args = [new Address(ME).toScVal(), nativeToScVal(id, { type: "u64" }), hubAmount(sac, amount)];
  if (method !== "repay") args.push(xdr.ScVal.scvVoid());
  return sorobanCall(XOXNO_CTRL, method, args);
}

/** Settle one loan action on the loan's venue. action: open | topup | repay. */
async function settleOnVenue(loan, action, colSac, debtSac, amount, debtAmt, full) {
  if (loan.venue === "xoxno") {
    if (action === "open") {
      if (!metaGet(`borrow_xoxno_supplied_loan_${loan.id}`)) {
        const supplied = await xoxnoSupply(colSac, amount);
        metaSet(`borrow_xoxno_supplied_loan_${loan.id}`, supplied.hash);
      }
      return xoxnoCall("borrow", debtSac, debtAmt);
    }
    if (action === "topup") return xoxnoSupply(colSac, amount);
    const repayKey = `borrow_xoxno_repaid_loan_${loan.id}_${amount}`;
    let res;
    if (metaGet(repayKey)) {
      res = { hash: metaGet(repayKey) };
    } else {
      res = await xoxnoCall("repay", debtSac, amount);
      metaSet(repayKey, res.hash);
    }
    if (full) {
      // Interest can leave a dust debt after repaying the borrowed amount. Clear it before withdrawing collateral.
      const id = await xoxnoAccountId();
      let remaining = 0n;
      try {
        remaining = BigInt(await xoxnoRead("get_borrow_amount", [nativeToScVal(id, { type: "u64" }), hubKey(debtSac)]));
      } catch {
        remaining = 0n;
      }
      if (remaining > 0n) {
        const dust = await xoxnoCall("repay", debtSac, remaining);
        log("cleared XOXNO dust debt", loan.id, remaining.toString(), dust.hash);
      }
      const withdrawKey = `borrow_xoxno_withdrew_loan_${loan.id}`;
      if (!metaGet(withdrawKey)) {
        const w = await xoxnoCall("withdraw", colSac, BigInt(loan.collateral_amount));
        metaSet(withdrawKey, w.hash);
      }
    }
    return res;
  }
  const pool = isLegacyBlendLoan(loan) ? LEGACY_BLEND.pool : BLEND_POOL;
  if (action === "open") return blendSubmit(pool, [blendReq(2, colSac, amount), blendReq(4, debtSac, debtAmt)]);
  if (action === "topup") return blendSubmit(pool, [blendReq(2, colSac, amount)]);
  const reqs = [blendReq(5, debtSac, amount)];
  if (full && BigInt(loan.collateral_amount) > 0n) reqs.push(blendReq(3, colSac, BigInt(loan.collateral_amount)));
  return blendSubmit(pool, reqs);
}

async function processEvent(ev) {
  const loan = db.prepare("SELECT * FROM loans WHERE id = ?").get(ev.loan_id);
  if (!loan) return;
  const tokenVenue = isLegacyBlendLoan(loan) ? "legacy" : loan.venue;
  const colInfo = assetFor(tokenVenue, loan.collateral_asset);
  const debtInfo = assetFor(tokenVenue, loan.debt_asset);
  const colA = await acct(colInfo);
  const debtA = await acct(debtInfo);
  const colSac = colInfo.sac;
  const debtSac = debtInfo.sac;

  try {
    const incomingAsset = ev.kind === "repay" ? debtA : colA;
    const verified = await verifyIncoming(incomingAsset, ev.tx_hash, ev.user);
    if (verified === undefined) return;
    if (verified === null) {
      db.prepare("UPDATE loan_events SET status = 'rejected', note = ?, updated_at = ? WHERE id = ?").run("Transfer could not be verified", now(), ev.id);
      if (ev.kind === "open") db.prepare("UPDATE loans SET status = 'rejected', note = ?, updated_at = ? WHERE id = ?").run("Collateral transfer not verified", now(), loan.id);
      return;
    }

    db.prepare("UPDATE loan_events SET status = 'batched', note = NULL, updated_at = ? WHERE id = ?").run(now(), ev.id);

    if (ev.kind === "open") {
      const colAmt = verified;
      const debtAmt = BigInt(loan.debt_amount);
      let settleTx = loan.settle_tx;
      if (!settleTx) {
        const unwrapTx = await unwrapOnce(colA, colAmt, `borrow_unwrap_${ev.id}`, loan.venue === "xoxno" ? async () => (await xoxnoCollateral(colSac)) >= colAmt : null);
        if (loan.venue === "xoxno" && unwrapTx === "recovered" && !metaGet(`borrow_xoxno_supplied_loan_${loan.id}`) && (await xoxnoCollateral(colSac)) >= colAmt) {
          // Supply already landed on an earlier attempt; only the borrow failed.
          metaSet(`borrow_xoxno_supplied_loan_${loan.id}`, "recovered");
        }
        const res = await settleOnVenue(loan, "open", colSac, debtSac, colAmt, debtAmt, false);
        settleTx = res.hash;
        db.prepare("UPDATE loans SET settle_tx = ?, note = ?, updated_at = ? WHERE id = ?").run(
          settleTx, "Settled on venue — delivering encrypted loan", now(), loan.id,
        );
      }
      const payout = await wrapAndSend(debtA, loan.user, debtAmt);
      const payoutSeal = JSON.stringify(seal(payout.pvk, debtAmt));
      db.prepare("UPDATE loans SET status = 'active', settle_tx = ?, payout_tx = ?, payout_seal = ?, note = ?, updated_at = ? WHERE id = ?").run(
        settleTx, payout.hash, payoutSeal, "Active on " + (loan.venue === "blend" ? (isLegacyBlendLoan(loan) ? "Blend V2b" : "Blend v2.1") : "XOXNO Lending"), now(), loan.id,
      );
      db.prepare("UPDATE loan_events SET status = 'settled', settle_tx = ?, note = NULL, updated_at = ? WHERE id = ?").run(settleTx, now(), ev.id);
      log("opened loan", loan.id, "settle=", settleTx, "payout=", payout.hash);
    } else if (ev.kind === "topup") {
      await unwrapOnce(colA, verified, `borrow_unwrap_${ev.id}`, null);
      const res = await settleOnVenue(loan, "topup", colSac, debtSac, verified, 0n, false);
      const settleTx = res.hash;
      db.prepare("UPDATE loan_events SET status = 'settled', settle_tx = ?, note = NULL, updated_at = ? WHERE id = ?").run(settleTx, now(), ev.id);
      log("topped up loan", loan.id, "add=", verified.toString(), "settle=", settleTx);
    } else if (ev.kind === "repay") {
      await unwrapOnce(debtA, verified, `borrow_unwrap_${ev.id}`, null);
      const isFull = BigInt(loan.debt_amount) === 0n;
      const colAmt = BigInt(loan.collateral_amount);
      const res = await settleOnVenue(loan, "repay", colSac, debtSac, verified, 0n, isFull && colAmt > 0n);
      const settleTx = res.hash;
      if (isFull && colAmt > 0n) {
        const ret = await wrapAndSend(colA, loan.user, colAmt);
        db.prepare("UPDATE loans SET status = 'closed', payout_tx = ?, note = ?, updated_at = ? WHERE id = ?").run(
          ret.hash, "Repaid in full — collateral returned", now(), loan.id,
        );
      }
      db.prepare("UPDATE loan_events SET status = 'settled', settle_tx = ?, note = NULL, updated_at = ? WHERE id = ?").run(settleTx, now(), ev.id);
      log("repaid loan", loan.id, "full=", isFull, "settle=", settleTx);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    log("event error", ev.id, msg);
    // Keep status as 'submitted' so transient/retryable errors can recover cleanly, while surfacing the note
    db.prepare("UPDATE loan_events SET status = 'submitted', note = ?, updated_at = ? WHERE id = ?").run(msg.slice(0, 220), now(), ev.id);
    if (ev.kind === "open") {
      db.prepare("UPDATE loans SET note = ?, updated_at = ? WHERE id = ?").run(msg.slice(0, 220), now(), loan.id);
    }
  }
}

log("started for batcher", ME, "Blend v2.1=", BLEND_POOL, "legacy Blend V2b=", LEGACY_BLEND?.pool ?? "none", "XOXNO=", XOXNO_CTRL);
while (true) {
  try {
    const pending = db.prepare("SELECT * FROM loan_events WHERE status IN ('submitted', 'batched') ORDER BY created_at ASC LIMIT 5").all();
    for (const ev of pending) await processEvent(ev);
  } catch (e) {
    log("loop error", e instanceof Error ? e.message : String(e));
  }
  await sleep(POLL_MS);
}
