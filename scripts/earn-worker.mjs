/**
 * Coffer Earn batcher (runs next to the web server via src/instrumentation.ts).
 * Users send private cXLM (or private cEARN shares) to the batcher account; the batcher groups them by venue
 * (Blend or DeFindex) and settles directly into Stellar Testnet Soroban contracts so only batch totals are public.
 *
 * Deposit batch:
 *   unwrap batch total cXLM -> supply into Blend Testnet v2.1 or deposit into DeFindex XLM Vault ->
 *   mint matching cEARN shares and send each user their part privately.
 * Redeem batch:
 *   unwrap batch total cEARN -> withdraw XLM from Blend Testnet v2.1 or DeFindex XLM Vault ->
 *   wrap XLM into cXLM and send each user their part privately.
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
const E = dep.earn;
const BLEND_POOL = E.venues.blend.pool;
const DEFINDEX_VAULT = E.venues.defindex.vault;
const XLM_SAC = E.depositAsset;
const PASS = Networks.TESTNET;
const RPC = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
const DATA = process.env.COFFER_DATA_DIR || (fs.existsSync("/data") ? "/data" : path.join(process.cwd(), ".data"));
const WINDOW = Number(process.env.EARN_BATCH_WINDOW_MS || 20_000);
const DFX_SCALE = 1000n; // 1 cEARN (7 decimals) = 1,000 raw DFXV units
const log = (...a) => console.log("[earn]", new Date().toISOString().slice(11, 19), ...a);

const file = process.env.COFFER_EARN_SECRETS_FILE ? JSON.parse(fs.readFileSync(process.env.COFFER_EARN_SECRETS_FILE, "utf8")) : {};
const SECRET = process.env.COFFER_EARN_STELLAR_SECRET || file.batcherSecret;
if (!SECRET) { log("not configured; Earn batcher is off"); process.exit(0); }

/* ───── DB ───── */
fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, "coffer.sqlite"));
db.exec("PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL;");
db.exec(`
  CREATE TABLE IF NOT EXISTS earn_requests (id TEXT PRIMARY KEY, venue TEXT NOT NULL DEFAULT 'blend', kind TEXT NOT NULL, user TEXT NOT NULL, tx_hash TEXT NOT NULL UNIQUE, seal TEXT,
    amount TEXT, payout TEXT, payout_seal TEXT, payout_tx TEXT, batch_id TEXT, status TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '[]', note TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS earn_batches (id TEXT PRIMARY KEY, venue TEXT NOT NULL DEFAULT 'blend', kind TEXT NOT NULL, total TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}',
    note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
`);
const erCols = db.prepare("PRAGMA table_info(earn_requests)").all().map((c) => c.name);
if (!erCols.includes("venue")) db.exec("ALTER TABLE earn_requests ADD COLUMN venue TEXT NOT NULL DEFAULT 'blend'");
const ebCols = db.prepare("PRAGMA table_info(earn_batches)").all().map((c) => c.name);
if (!ebCols.includes("venue")) db.exec("ALTER TABLE earn_batches ADD COLUMN venue TEXT NOT NULL DEFAULT 'blend'");

const now = () => Date.now();
const reqs = (where, ...a) => db.prepare("SELECT * FROM earn_requests WHERE " + where + " ORDER BY created_at").all(...a);
function stepReq(id, s, extra = {}) {
  const r = db.prepare("SELECT steps FROM earn_requests WHERE id = ?").get(id);
  const steps = r ? JSON.parse(r.steps) : [];
  if (!steps.some((x) => x.s === s && x.tx === extra.tx)) steps.push({ s, at: now(), ...extra });
  db.prepare("UPDATE earn_requests SET status = ?, steps = ?, note = ?, updated_at = ? WHERE id = ?").run(s, JSON.stringify(steps), extra.note ?? null, now(), id);
}
function saveBatch(b) { db.prepare("UPDATE earn_batches SET status = ?, data = ?, note = ?, updated_at = ? WHERE id = ?").run(b.status, JSON.stringify(b.data), b.note ?? null, now(), b.id); }

/* ───── Stellar confidential accounts (cXLM and cEARN) ───── */
const server = new rpc.Server(RPC);
const kp = Keypair.fromSecret(SECRET);
const ME = kp.publicKey();
const signer = keypairSigner(SECRET, PASS);
const provers = {};
const prover = (n) => (provers[n] ??= new CircuitProver(loadCircuit(n)));

function account(token) {
  const root = kp.sign(Buffer.from(sep53Payload(skSigningMessage(token, ME))));
  const keys = deriveKeys(deriveSk(new Uint8Array(root), token, ME).sk, addressToField(token));
  const client = new ChainClient({ rpcUrl: RPC, networkPassphrase: PASS, contracts: { token, verifier: dep.verifier, auditor: dep.auditor } });
  const engine = new StateEngine({ client, store: new JsonFileStore(path.join(DATA, "earn-state-" + token + ".json")), keys, address: ME, fromLedger: E.fromLedger });
  return { token, keys, client, engine };
}

async function ensureRegistered(A, label) {
  const bal = await A.client.confidentialBalance(ME).catch(() => null);
  if (bal) return;
  log("registering batcher on", label);
  const wit = buildRegisterWitness(A.keys, ME);
  const { proof } = await prover("register").prove(wit.inputs);
  await submitRegister(A.client, signer, ME, 0, wit, proof);
  log("registered batcher on", label);
}

const cXLM = account(E.cDeposit);
const cBLEND = account(E.venues.blend.shareToken);
const cDFX = account(E.venues.defindex.shareToken);
const shareAcct = (venue) => (venue === "defindex" ? cDFX : cBLEND);
const shareUnderlyingOf = (venue) => (venue === "defindex" ? E.venues.defindex.shareUnderlying : E.venues.blend.shareUnderlying);
await ensureRegistered(cXLM, "cXLM");
await ensureRegistered(cBLEND, "cBLEND");
await ensureRegistered(cDFX, "cDFX");
db.prepare("DELETE FROM earn_requests WHERE steps LIKE '%0x%' OR created_at < 1797786000000").run();
db.prepare("DELETE FROM earn_batches WHERE data LIKE '%0x%' OR created_at < 1797786000000").run();

async function sync(A) {
  try { return await A.engine.sync(); } catch (e) { if (e instanceof StateDivergedError && e.report?.spendableOk) return A.engine.current(); throw e; }
}
async function mergeIfNeeded(A) {
  const st = await sync(A);
  if (st.receiving.v > 0n) { await submitMerge(A.client, signer, ME); await sync(A); }
}
async function sendPrivate(A, to, amount) {
  await mergeIfNeeded(A);
  const sp = await A.engine.spendableForProof();
  if (sp.v < amount) throw new Error("batcher spendable too low on " + A.token.slice(0, 6));
  const rec = await A.client.confidentialBalance(to), me = await A.client.confidentialBalance(ME);
  if (!rec) throw new Error("recipient not registered");
  const [kAudR, kAudS] = await Promise.all([A.client.auditorKey(rec.auditorId), A.client.auditorKey(me.auditorId)]);
  const w = buildTransferWitness({ keys: A.keys, v: sp.v, r: sp.r, amount, pvkB: rec.viewingPublicKey, kAudR, kAudS });
  const { proof } = await prover("transfer").prove(w.inputs);
  const r = await submitTransfer(A.client, signer, ME, to, w, proof);
  await A.engine.setSpendable(w.next).catch(() => {});
  return r.hash;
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
async function incoming(A, txHash, from) {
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

/* ───── Soroban helpers (Blend & DeFindex) ───── */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitTx(h) {
  for (let i = 0; i < 40; i++) {
    await sleep(1500);
    const g = await server.getTransaction(h);
    if (g.status === "SUCCESS") return { hash: h, val: g.returnValue ? scValToNative(g.returnValue) : null };
    if (g.status === "FAILED") throw new Error("tx failed " + h);
  }
  throw new Error("tx timeout " + h);
}

async function sorobanCall(contractId, method, args = [], extraFee = 100_000) {
  const a = await server.getAccount(ME);
  const c = new Contract(contractId);
  let tx = new TransactionBuilder(a, { fee: String(Number(BASE_FEE) + extraFee), networkPassphrase: PASS })
    .addOperation(c.call(method, ...args))
    .setTimeout(120)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(`sim ${method} failed: ${sim.error}`);
  if (sim.transactionData) {
    const data = sim.transactionData.build();
    const res = data.resources();
    res.instructions(Math.ceil(res.instructions() * 1.3));
    sim.transactionData._data = data;
  }
  tx = rpc.assembleTransaction(tx, sim).build();
  tx.sign(kp);
  const s = await server.sendTransaction(tx);
  if (s.status === "ERROR") throw new Error(`send ${method} error`);
  return await waitTx(s.hash);
}

async function sorobanRead(contractId, method, args = []) {
  const a = await server.getAccount(ME);
  const c = new Contract(contractId);
  const tx = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(c.call(method, ...args)).setTimeout(30).build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) throw new Error(`read ${method} failed`);
  return scValToNative(sim.result.retval);
}

function blendRequest(requestType, asset, amount) {
  return xdr.ScVal.scvMap([
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("address"), val: new Address(asset).toScVal() }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("amount"), val: nativeToScVal(amount, { type: "i128" }) }),
    new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("request_type"), val: nativeToScVal(requestType, { type: "u32" }) }),
  ]);
}

// cBLEND shares were issued as Blend V2 bTokens. After moving the batcher's XLM to Blend v2.1, shares stay denominated
// in the old V2 bToken unit (shareScale.unitRate), so existing holders keep the same XLM value and keep earning yield.
const SCALE = E.venues.blend.shareScale ?? null;
const S12 = 1_000_000_000_000n;
async function blendRate() {
  const reserve = await sorobanRead(BLEND_POOL, "get_reserve", [new Address(XLM_SAC).toScVal()]);
  return BigInt(reserve.data.b_rate);
}

async function blendDeposit(amount) {
  const beforePos = await sorobanRead(BLEND_POOL, "get_positions", [new Address(ME).toScVal()]);
  const beforeB = BigInt(beforePos?.supply?.["0"] ?? beforePos?.supply?.[0] ?? 0n);
  const res = await sorobanCall(BLEND_POOL, "submit", [
    new Address(ME).toScVal(), new Address(ME).toScVal(), new Address(ME).toScVal(),
    xdr.ScVal.scvVec([blendRequest(0, XLM_SAC, amount)]),
  ]);
  const afterB = BigInt(res.val?.supply?.["0"] ?? res.val?.supply?.[0] ?? beforeB);
  const bTokens = afterB > beforeB ? afterB - beforeB : amount;
  let shares = bTokens;
  if (SCALE) {
    const rate = await blendRate();
    shares = (bTokens * rate) / BigInt(SCALE.unitRate);
  }
  return { hash: res.hash, shares };
}

async function blendWithdraw(cEarnShares) {
  const bRate = await blendRate();
  let xlmOut = (cEarnShares * bRate) / S12;
  if (SCALE) {
    // shares -> XLM at the old unit, grown by v2.1's b_rate increase since the migration
    xlmOut = (cEarnShares * BigInt(SCALE.unitRate) * bRate) / (S12 * BigInt(SCALE.poolRateAtMigration));
  }
  if (xlmOut <= 0n) throw new Error("zero withdraw amount");
  const res = await sorobanCall(BLEND_POOL, "submit", [
    new Address(ME).toScVal(), new Address(ME).toScVal(), new Address(ME).toScVal(),
    xdr.ScVal.scvVec([blendRequest(1, XLM_SAC, xlmOut)]),
  ]);
  return { hash: res.hash, xlmOut };
}

async function defindexDeposit(amount) {
  const res = await sorobanCall(DEFINDEX_VAULT, "deposit", [
    xdr.ScVal.scvVec([nativeToScVal(amount, { type: "i128" })]),
    xdr.ScVal.scvVec([nativeToScVal(0n, { type: "i128" })]),
    new Address(ME).toScVal(),
    xdr.ScVal.scvBool(true),
  ]);
  const dfxvShares = BigInt(res.val?.[1] ?? 0n);
  if (dfxvShares <= 0n) throw new Error("zero DeFindex shares minted");
  return { hash: res.hash, shares: dfxvShares * DFX_SCALE };
}

async function defindexWithdraw(cEarnShares) {
  let dfxvShares = cEarnShares / DFX_SCALE;
  if (dfxvShares <= 0n) dfxvShares = 1n;
  const bal = BigInt(await sorobanRead(DEFINDEX_VAULT, "balance", [new Address(ME).toScVal()]));
  if (dfxvShares > bal && bal > 0n) dfxvShares = bal;
  const res = await sorobanCall(DEFINDEX_VAULT, "withdraw", [
    nativeToScVal(dfxvShares, { type: "i128" }),
    xdr.ScVal.scvVec([nativeToScVal(0n, { type: "i128" })]),
    new Address(ME).toScVal(),
  ]);
  const xlmOut = BigInt(res.val?.[0] ?? 0n);
  if (xlmOut <= 0n) throw new Error("zero DeFindex XLM returned");
  return { hash: res.hash, xlmOut };
}

/* ───── Batch state machine ───── */
async function verifySubmitted() {
  for (const r of reqs("status = 'submitted'")) {
    const A = r.kind === "deposit" ? cXLM : shareAcct(r.venue);
    const amt = await incoming(A, r.tx_hash, r.user);
    if (amt === undefined) continue;
    if (amt === null || amt <= 0n) { stepReq(r.id, "rejected", { note: "Transfer not found on Stellar Testnet" }); continue; }
    if (r.kind === "deposit" && amt < 10_000_000n) { stepReq(r.id, "rejected", { note: "Minimum deposit is 1 XLM" }); continue; }
    db.prepare("UPDATE earn_requests SET amount = ?, updated_at = ? WHERE id = ?").run(amt.toString(), now(), r.id);
    log("verified", r.venue, r.kind, r.id, (Number(amt) / 1e7).toFixed(4));
  }
}

function openBatch(kind, venue) {
  const active = db.prepare("SELECT * FROM earn_batches WHERE kind = ? AND venue = ? AND status NOT IN ('done','failed') ORDER BY created_at LIMIT 1").get(kind, venue);
  if (active) return { ...active, data: JSON.parse(active.data) };
  const ready = reqs("kind = ? AND venue = ? AND status = 'submitted' AND amount IS NOT NULL AND batch_id IS NULL", kind, venue);
  if (!ready.length) return null;
  if (now() - ready[0].created_at < WINDOW && !process.argv.includes("--once")) return null;
  const total = ready.reduce((a, r) => a + BigInt(r.amount), 0n);
  const id = "eb_" + now().toString(36) + Math.random().toString(36).slice(2, 6);
  db.prepare("INSERT INTO earn_batches (id, venue, kind, total, status, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)")
    .run(id, venue, kind, total.toString(), "batched", "{}", now(), now());
  for (const r of ready) {
    db.prepare("UPDATE earn_requests SET batch_id = ? WHERE id = ?").run(id, r.id);
    stepReq(r.id, "batched");
  }
  log("batch", id, venue, kind, "users:", ready.length, "total:", (Number(total) / 1e7).toFixed(4));
  return { id, venue, kind, total: total.toString(), status: "batched", data: {} };
}

function advance(b, status, reqStep, extra = {}) {
  b.status = status; saveBatch(b);
  if (reqStep) for (const r of reqs("batch_id = ?", b.id)) stepReq(r.id, reqStep, extra);
}

async function depositBatch(b) {
  const d = b.data, total = BigInt(b.total);
  if (b.status === "batched") {
    if (!d.unwrapTx) { d.unwrapTx = await unwrap(cXLM, total); saveBatch(b); }
    advance(b, "unwrapped", "unwrapped", { tx: d.unwrapTx });
  }
  if (b.status === "unwrapped") {
    if (!d.vaultTx) {
      const r = b.venue === "defindex" ? await defindexDeposit(total) : await blendDeposit(total);
      d.vaultTx = r.hash;
      d.shares = r.shares.toString();
      saveBatch(b);
    }
    const shares = BigInt(d.shares);
    if (!d.mintTx) {
      const m = await sorobanCall(shareUnderlyingOf(b.venue), "mint", [new Address(ME).toScVal(), nativeToScVal(shares, { type: "i128" })]);
      d.mintTx = m.hash;
      saveBatch(b);
    }
    if (!d.wrapTx) {
      d.wrapTx = (await submitDeposit(shareAcct(b.venue).client, signer, ME, ME, shares)).hash;
      saveBatch(b);
    }
    const rows = reqs("batch_id = ?", b.id);
    for (const r of rows) {
      if (r.payout_tx) continue;
      const v = (shares * BigInt(r.amount)) / total;
      const S = shareAcct(b.venue);
      const pvk = (await S.client.confidentialBalance(r.user)).viewingPublicKey;
      const h = await sendPrivate(S, r.user, v);
      db.prepare("UPDATE earn_requests SET payout = ?, payout_seal = ?, payout_tx = ? WHERE id = ?").run(v.toString(), JSON.stringify(seal(pvk, v)), h, r.id);
      stepReq(r.id, "in_vault", { tx: d.vaultTx });
    }
    advance(b, "done");
    log("deposit done", b.id, b.venue, "vaultTx:", d.vaultTx);
  }
}

async function redeemBatch(b) {
  const d = b.data, total = BigInt(b.total);
  if (b.status === "batched") {
    if (!d.unwrapTx) { d.unwrapTx = await unwrap(shareAcct(b.venue), total); saveBatch(b); }
    if (!d.vaultTx) {
      const r = b.venue === "defindex" ? await defindexWithdraw(total) : await blendWithdraw(total);
      d.vaultTx = r.hash;
      d.xlmOut = r.xlmOut.toString();
      saveBatch(b);
    }
    advance(b, "out_of_vault", "out_of_vault", { tx: d.vaultTx });
  }
  if (b.status === "out_of_vault") {
    const out = BigInt(d.xlmOut);
    if (!d.wrapTx) { d.wrapTx = (await submitDeposit(cXLM.client, signer, ME, ME, out)).hash; saveBatch(b); }
    const rows = reqs("batch_id = ?", b.id);
    for (const r of rows) {
      if (r.payout_tx) continue;
      const v = (out * BigInt(r.amount)) / total;
      const pvk = (await cXLM.client.confidentialBalance(r.user)).viewingPublicKey;
      const h = await sendPrivate(cXLM, r.user, v);
      db.prepare("UPDATE earn_requests SET payout = ?, payout_seal = ?, payout_tx = ? WHERE id = ?").run(v.toString(), JSON.stringify(seal(pvk, v)), h, r.id);
      stepReq(r.id, "done", { tx: h });
    }
    advance(b, "done");
    log("redeem done", b.id, b.venue, "vaultTx:", d.vaultTx);
  }
}

async function tick() {
  await verifySubmitted();
  for (const venue of ["blend", "defindex"]) {
    for (const [kind, run] of [["deposit", depositBatch], ["redeem", redeemBatch]]) {
      const b = openBatch(kind, venue);
      if (!b) continue;
      try { await run(b); } catch (e) { b.note = String(e.message || e).slice(0, 300); saveBatch(b); log(venue, kind, b.id, "error:", b.note); }
    }
  }
}

log("batcher", ME, "blend", BLEND_POOL, "defindex", DEFINDEX_VAULT);
const ONCE = process.argv.includes("--once");
for (;;) {
  try { await tick(); } catch (e) { log("tick", e.message); }
  if (ONCE) break;
  await sleep(Number(process.env.EARN_TICK_MS || 8_000));
}
for (const p of Object.values(provers)) await p.destroy().catch(() => {});
