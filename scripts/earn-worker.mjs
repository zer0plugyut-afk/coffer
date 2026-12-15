/**
 * Coffer Earn batcher (runs next to the web server; see railway.json). Modeled on Zama's confidential-vault batcher:
 * users send private USDC (or private cEARN shares) to the batcher account, the batcher groups them into a batch and
 * only the batch total ever becomes public.
 *
 * Deposit batch: unwrap the batch total -> bridge Stellar USDC to Sepolia through Tidepool -> deposit into the
 *   Coffer Earn USDC Morpho vault -> mint the matching EARN shares, wrap them as cEARN and send each user their part
 *   as a private transfer.
 * Redeem batch: redeem the vault shares (repaying part of the test borrow first when the market is short of free
 *   liquidity) -> bridge back to Stellar through Tidepool -> wrap as private USDC -> send each user their part privately.
 *
 * The batcher decrypts each incoming transfer with its own key to learn the amount (needed to split shares). The
 * web API never returns those amounts; users read their own amounts from seals made to their viewing key.
 *
 * Env: COFFER_EARN_STELLAR_SECRET, COFFER_EARN_EVM_KEY, SEPOLIA_RPC_URL (or COFFER_EARN_SECRETS_FILE for local runs).
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Address, Asset, BASE_FEE, Contract, Horizon, Keypair, Memo, Networks, Operation, TransactionBuilder, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import {
  ChainClient, CircuitProver, H, StateDivergedError, StateEngine, addressToField, buildTransferWitness, buildWithdrawWitness, bytesToHex, deriveKeys, deriveSk,
  disclosureNonce, disclosureOriginator, ecdh, encryptAmount, fetchEvents, isDisclosableEvent, keypairSigner, pointToBytes, randomScalar, scalarMul,
  sep53Payload, skSigningMessage, submitDeposit, submitMerge, submitTransfer, submitWithdraw, toHex32,
} from "stellar-confidential-token-sdk";
import { JsonFileStore } from "stellar-confidential-token-sdk/state/json-store";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { ethers } from "ethers";

const dep = JSON.parse(fs.readFileSync(new URL("../src/lib/deployment.json", import.meta.url), "utf8"));
const E = dep.earn, S = E.sepolia;
const PASS = Networks.TESTNET;
const RPC = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org";
const HZ = process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
const TIDEPOOL = process.env.TIDEPOOL_API || "https://www.usetidepool.tech/v0";
const DATA = process.env.COFFER_DATA_DIR || (fs.existsSync("/data") ? "/data" : path.join(process.cwd(), ".data"));
const WINDOW = Number(process.env.EARN_BATCH_WINDOW_MS || 60_000);
const SAMPLE = Number(process.env.EARN_SAMPLE_MS || 10 * 60_000);
const ASSET_STELLAR = "nep141:stellar-0da9087074a12ebeb5dcdc8bcf33cf163ab498fc.tp-omft.testnet";
const ASSET_SEPOLIA = "nep141:eth-0x2e6ad9e6d59bb4585ea0e6762c3b637dde29dad2.tp-omft.testnet";
const SHARE_SCALE = 10n ** 11n; // 1 cEARN unit (7 decimals) = 1e11 vault share units (18 decimals)
const log = (...a) => console.log("[earn]", new Date().toISOString().slice(11, 19), ...a);

const file = process.env.COFFER_EARN_SECRETS_FILE ? JSON.parse(fs.readFileSync(process.env.COFFER_EARN_SECRETS_FILE, "utf8")) : {};
const SECRET = process.env.COFFER_EARN_STELLAR_SECRET || file.batcherSecret;
const EVM_KEY = process.env.COFFER_EARN_EVM_KEY || file.evmKey;
const EVM_RPC = process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";
if (!SECRET || !EVM_KEY) { log("not configured; Earn batcher is off"); process.exit(0); }

/* ───── DB ───── */
fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, "coffer.sqlite"));
db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
db.exec(`
  CREATE TABLE IF NOT EXISTS earn_requests (id TEXT PRIMARY KEY, kind TEXT NOT NULL, user TEXT NOT NULL, tx_hash TEXT NOT NULL UNIQUE, seal TEXT,
    amount TEXT, payout TEXT, payout_seal TEXT, payout_tx TEXT, batch_id TEXT, status TEXT NOT NULL, steps TEXT NOT NULL DEFAULT '[]', note TEXT,
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS earn_requests_user ON earn_requests(user, created_at);
  CREATE TABLE IF NOT EXISTS earn_batches (id TEXT PRIMARY KEY, kind TEXT NOT NULL, total TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}',
    note TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS earn_stats (ts INTEGER PRIMARY KEY, total_assets REAL, share_price REAL, supply_apy REAL, borrow_apy REAL, utilization REAL);
  CREATE TABLE IF NOT EXISTS earn_faucet (address TEXT PRIMARY KEY, last_at INTEGER NOT NULL);
`);
const now = () => Date.now();
const reqs = (where, ...a) => db.prepare("SELECT * FROM earn_requests WHERE " + where).all(...a);
function stepReq(id, status, extra = {}) {
  const r = db.prepare("SELECT steps FROM earn_requests WHERE id = ?").get(id);
  const steps = JSON.parse(r.steps);
  if (!steps.some((s) => s.s === status)) steps.push({ s: status, at: now(), ...(extra.tx ? { tx: extra.tx } : {}), ...(extra.chain ? { chain: extra.chain } : {}) });
  db.prepare("UPDATE earn_requests SET status = ?, steps = ?, note = ?, updated_at = ? WHERE id = ?").run(status, JSON.stringify(steps), extra.note ?? null, now(), id);
}
const saveBatch = (b) => db.prepare("UPDATE earn_batches SET status = ?, data = ?, note = ?, updated_at = ? WHERE id = ?").run(b.status, JSON.stringify(b.data), b.note ?? null, now(), b.id);
const loadBatch = (row) => ({ ...row, data: JSON.parse(row.data) });
function advance(b, status, step, extra = {}) {
  b.status = status; b.note = null; saveBatch(b);
  if (step) for (const r of reqs("batch_id = ?", b.id)) if (r.status !== "done") stepReq(r.id, step, extra);
}

/* ───── Stellar ───── */
const server = new rpc.Server(RPC);
const hz = new Horizon.Server(HZ);
const kp = Keypair.fromSecret(SECRET);
const ME = kp.publicKey();
const signer = keypairSigner(SECRET, PASS);
const USDC = new Asset("USDC", E.usdcIssuer);
const provers = {};
const prover = (n) => (provers[n] ??= new CircuitProver(loadCircuit(n)));
function account(token) {
  const root = kp.sign(Buffer.from(sep53Payload(skSigningMessage(token, ME))));
  const keys = deriveKeys(deriveSk(new Uint8Array(root), token, ME).sk, addressToField(token));
  const client = new ChainClient({ rpcUrl: RPC, networkPassphrase: PASS, contracts: { token, verifier: dep.verifier, auditor: dep.auditor } });
  const engine = new StateEngine({ client, store: new JsonFileStore(path.join(DATA, "earn-state-" + token + ".json")), keys, address: ME, fromLedger: E.fromLedger });
  return { token, keys, client, engine };
}
const cUSDC = account(E.cUsdc), cEARN = account(E.cEarn);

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
/** Amount of the private transfer in txHash from 'from' to the batcher, or null. */
async function incoming(A, txHash, from) {
  const g = await server.getTransaction(txHash);
  if (g.status !== "SUCCESS") return g.status === "NOT_FOUND" ? undefined : null;
  const { events } = await fetchEvents(A.client, { startLedger: g.ledger });
  const ev = events.find((e) => e.txHash === txHash && isDisclosableEvent(e) && e.to === ME);
  if (!ev || disclosureOriginator(ev).account !== from) return null;
  return A.engine.decryptIncoming(ev.rE, ev.vTilde, disclosureNonce(ev)).vTransfer;
}
const hex = (u) => bytesToHex(u).replace(/^0x/, "");
/** Seal an amount to a viewing public key (same scheme as src/lib/swap-core.ts sealAmount). */
function seal(pvk, amount) {
  const r = randomScalar(), n = randomScalar(), s = ecdh(r, pvk);
  return { R: hex(pointToBytes(scalarMul(r, H))), c: toHex32(encryptAmount(amount, s, n)).replace(/^0x/, ""), n: toHex32(n).replace(/^0x/, "") };
}
async function waitTx(h) {
  for (let i = 0; i < 40; i++) { await sleep(1500); const g = await server.getTransaction(h); if (g.status === "SUCCESS") return g; if (g.status === "FAILED") throw new Error("failed " + h); }
  throw new Error("timeout " + h);
}
async function soroban(op) {
  const a = await server.getAccount(ME);
  let tx = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(op).setTimeout(120).build();
  tx = await server.prepareTransaction(tx); tx.sign(kp);
  const s = await server.sendTransaction(tx);
  if (s.status === "ERROR") throw new Error("rejected");
  await waitTx(s.hash); return s.hash;
}
const stroopsStr = (v) => (v / 10_000_000n).toString() + "." + (v % 10_000_000n).toString().padStart(7, "0");

/* ───── Sepolia ───── */
const provider = new ethers.JsonRpcProvider(EVM_RPC, 11155111, { staticNetwork: true });
const evm = new ethers.Wallet(EVM_KEY, provider);
const vault = new ethers.Contract(S.vault, [
  "function deposit(uint256,address) returns (uint256)", "function redeem(uint256,address,address) returns (uint256)", "function totalAssets() view returns (uint256)",
  "function totalSupply() view returns (uint256)", "function balanceOf(address) view returns (uint256)", "function convertToAssets(uint256) view returns (uint256)",
  "function previewRedeem(uint256) view returns (uint256)",
], evm);
const erc20 = (a) => new ethers.Contract(a, ["function approve(address,uint256) returns (bool)", "function allowance(address,address) view returns (uint256)", "function balanceOf(address) view returns (uint256)", "function transfer(address,uint256) returns (bool)", "function mint(address,uint256)"], evm);
const usdc = erc20(S.usdc), usdt = erc20(S.usdt);
const MP = [S.market.loanToken, S.market.collateralToken, S.market.oracle, S.market.irm, BigInt(S.market.lltv)];
const MPT = "(address loanToken,address collateralToken,address oracle,address irm,uint256 lltv)";
const morpho = new ethers.Contract(S.morpho, [
  "function market(bytes32) view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee)",
  "function position(bytes32,address) view returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral)",
  "function supplyCollateral(" + MPT + ",uint256,address,bytes)", "function borrow(" + MPT + ",uint256,uint256,address,address) returns (uint256,uint256)",
  "function repay(" + MPT + ",uint256,uint256,address,bytes) returns (uint256,uint256)", "function accrueInterest(" + MPT + ")",
], evm);
const irm = new ethers.Contract(S.market.irm, ["function borrowRateView(" + MPT + ",(uint128,uint128,uint128,uint128,uint128,uint128)) view returns (uint256)"], provider);
async function send(c, fn, ...args) {
  const gas = await c[fn].estimateGas(...args);
  const tx = await c[fn](...args, { gasLimit: (gas * 15n) / 10n });
  const rc = await tx.wait();
  if (rc.status !== 1) throw new Error(fn + " reverted " + tx.hash);
  return tx.hash;
}
async function approve(token, spender, amount) { if ((await token.allowance(evm.address, spender)) < amount) await send(token, "approve", spender, ethers.MaxUint256); }
async function vaultDeposit(assets) {
  await approve(usdc, S.vault, assets);
  const before = await vault.balanceOf(evm.address);
  const hash = await send(vault, "deposit", assets, evm.address);
  return { hash, shares: (await vault.balanceOf(evm.address)) - before };
}
async function debtOf(who) {
  const [mk, pos] = await Promise.all([morpho.market(S.market.id), morpho.position(S.market.id, who)]);
  return mk.totalBorrowShares === 0n ? 0n : (BigInt(pos.borrowShares) * (mk.totalBorrowAssets + 1n)) / (mk.totalBorrowShares + 1_000_000n);
}
/** Make sure the market has free liquidity for 'assets': repay part of the test borrow (ours first) if needed. */
async function ensureLiquidity(assets) {
  await send(morpho, "accrueInterest", MP);
  const mk = await morpho.market(S.market.id);
  const free = mk.totalSupplyAssets - mk.totalBorrowAssets;
  const want = (assets * 105n) / 100n;
  if (free >= want) return [];
  let need = want - free;
  const txs = [];
  for (const who of [evm.address, S.market.borrower ?? "0x55F2c8044D790e1b8369508c31c756c0c2Ca0E93"]) {
    if (need <= 0n) break;
    const debt = await debtOf(who);
    const amt = need < (debt * 999n) / 1000n ? need : (debt * 999n) / 1000n;
    if (amt <= 0n) continue;
    await send(usdc, "mint", evm.address, amt);
    await approve(usdc, S.morpho, amt);
    txs.push(await send(morpho, "repay", MP, amt, 0n, who, "0x"));
    need -= amt;
  }
  return txs;
}
/** Keep utilization near 90% so the vault keeps earning: borrow against fresh test USDT when it drops below 85%. */
async function rebalance() {
  const mk = await morpho.market(S.market.id);
  if (mk.totalSupplyAssets === 0n) return null;
  if (mk.totalBorrowAssets * 100n >= mk.totalSupplyAssets * 85n) return null;
  const x = (mk.totalSupplyAssets * 90n) / 100n - mk.totalBorrowAssets;
  await send(usdt, "mint", evm.address, x * 2n);
  await approve(usdt, S.morpho, x * 2n);
  await send(morpho, "supplyCollateral", MP, x * 2n, evm.address, "0x");
  const h = await send(morpho, "borrow", MP, x, 0n, evm.address, evm.address);
  log("rebalanced: borrowed", ethers.formatUnits(x, 6), h);
  return h;
}
async function readStats() {
  const [ta, one, mk] = await Promise.all([vault.totalAssets(), vault.convertToAssets(10n ** 24n), morpho.market(S.market.id)]);
  const rate = await irm.borrowRateView(MP, [...mk]);
  const util = mk.totalSupplyAssets > 0n ? Number(mk.totalBorrowAssets) / Number(mk.totalSupplyAssets) : 0;
  const r = Number(rate) / 1e18;
  return { totalAssets: Number(ethers.formatUnits(ta, 6)), sharePrice: Number(ethers.formatUnits(one, 12)), borrowApy: Math.expm1(r * 31536000), supplyApy: Math.expm1(r * 31536000 * util * (1 - Number(mk.fee) / 1e18)), utilization: util };
}

/* ───── Tidepool bridge ───── */
async function tp(p, body) {
  const r = await fetch(TIDEPOOL + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("Tidepool " + p + " " + r.status + " " + (j.message || ""));
  return j;
}
async function quote(dir, amount) {
  const fwd = dir === "fwd";
  const q = await tp("/quote", {
    dry: false, swapType: "EXACT_INPUT", slippageTolerance: 100, depositType: "ORIGIN_CHAIN", refundType: "ORIGIN_CHAIN", recipientType: "DESTINATION_CHAIN",
    deadline: new Date(now() + 60 * 60_000).toISOString(), originAsset: fwd ? ASSET_STELLAR : ASSET_SEPOLIA, destinationAsset: fwd ? ASSET_SEPOLIA : ASSET_STELLAR,
    amount: amount.toString(), refundTo: fwd ? ME : evm.address, recipient: fwd ? evm.address : ME, depositMode: fwd ? "MEMO" : "SIMPLE",
  });
  return { depositAddress: q.quote.depositAddress, depositMemo: q.quote.depositMemo ?? null, quotedOut: q.quote.amountOut };
}
async function payStellar(br, amount) {
  const a = await hz.loadAccount(ME);
  const memo = /^\d+$/.test(br.depositMemo) ? Memo.id(br.depositMemo) : Memo.text(br.depositMemo);
  const tx = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS, memo })
    .addOperation(Operation.payment({ destination: br.depositAddress, asset: USDC, amount: stroopsStr(amount) })).setTimeout(120).build();
  tx.sign(kp);
  return (await hz.submitTransaction(tx)).hash;
}
async function bridgeStatus(br) {
  const q = new URLSearchParams({ depositAddress: br.depositAddress, ...(br.depositMemo ? { depositMemo: br.depositMemo } : {}) });
  return tp("/status?" + q.toString());
}

/* ───── Batches ───── */
async function verifySubmitted() {
  for (const r of reqs("status = 'submitted' ORDER BY created_at")) {
    try {
      const A = r.kind === "deposit" ? cUSDC : cEARN;
      const v = await incoming(A, r.tx_hash, r.user);
      if (v === undefined) { if (now() - r.created_at > 10 * 60_000) stepReq(r.id, "rejected", { note: "That transaction wasn't found on Testnet." }); continue; }
      if (v === null || v <= 0n) { stepReq(r.id, "rejected", { note: "That transaction isn't a private transfer from this account to Earn." }); continue; }
      db.prepare("UPDATE earn_requests SET amount = ? WHERE id = ?").run(v.toString(), r.id);
      stepReq(r.id, "batched");
      log(r.kind, "request verified", r.id);
    } catch (e) { log("verify error", r.id, e.message); }
  }
}
function openBatch(kind) {
  const b = db.prepare("SELECT * FROM earn_batches WHERE kind = ? AND status NOT IN ('done','failed') ORDER BY created_at LIMIT 1").get(kind);
  if (b) return loadBatch(b);
  const rows = reqs("kind = ? AND status = 'batched' AND batch_id IS NULL ORDER BY created_at", kind);
  if (!rows.length || now() - rows[0].updated_at < WINDOW) return null;
  const total = rows.reduce((s, r) => s + BigInt(r.amount), 0n);
  const id = kind[0] + "-" + now().toString(36);
  db.prepare("INSERT INTO earn_batches (id, kind, total, status, data, created_at, updated_at) VALUES (?,?,?,?,?,?,?)").run(id, kind, total.toString(), "collecting", "{}", now(), now());
  for (const r of rows) db.prepare("UPDATE earn_requests SET batch_id = ?, updated_at = ? WHERE id = ?").run(id, now(), r.id);
  log(kind, "batch", id, "of", rows.length, "total", total.toString());
  return loadBatch(db.prepare("SELECT * FROM earn_batches WHERE id = ?").get(id));
}
async function pollBridge(b, outDecimals) {
  const st = await bridgeStatus(b.data.bridge);
  if (st.status === "SUCCESS") {
    b.data.bridgeOut = st.swapDetails?.amountOut;
    b.data.bridgeDestTxs = (st.swapDetails?.destinationChainTxHashes ?? []).map((t) => t.hash);
    if (!b.data.bridgeOut) throw new Error("bridge finished without an amount");
    return true;
  }
  if (["REFUNDED", "FAILED"].includes(st.status)) { b.status = "failed"; b.note = "Bridge " + st.status.toLowerCase(); saveBatch(b); throw new Error(b.note); }
  return false;
}

async function depositBatch(b) {
  const total = BigInt(b.total), d = b.data;
  if (b.status === "collecting") { d.unwrapTx = await unwrap(cUSDC, total); advance(b, "unwrapped", "unwrapped", { tx: d.unwrapTx }); }
  if (b.status === "unwrapped") {
    d.bridge ??= await quote("fwd", total); saveBatch(b);
    if (!d.payTx) { d.payTx = await payStellar(d.bridge, total); saveBatch(b); await tp("/deposit/submit", { txHash: d.payTx, depositAddress: d.bridge.depositAddress, memo: d.bridge.depositMemo }).catch(() => {}); }
    advance(b, "bridging", "bridging", { tx: d.payTx });
  }
  if (b.status === "bridging") { if (!(await pollBridge(b))) return; advance(b, "bridged"); }
  if (b.status === "bridged") {
    const r = await vaultDeposit(BigInt(d.bridgeOut));
    d.vaultTx = r.hash; d.vaultShares = r.shares.toString();
    advance(b, "in_vault", "in_vault", { tx: r.hash, chain: "sepolia" });
  }
  if (b.status === "in_vault") {
    const rows = reqs("batch_id = ?", b.id);
    const vs = BigInt(d.vaultShares);
    const part = (r) => (vs * BigInt(r.amount)) / total / SHARE_SCALE;
    const sum = rows.reduce((s, r) => s + part(r), 0n);
    if (!d.mintTx) { d.mintTx = await soroban(new Contract(E.shareUnderlying).call("mint", new Address(ME).toScVal(), nativeToScVal(sum, { type: "i128" }))); saveBatch(b); }
    if (!d.wrapTx) { d.wrapTx = (await submitDeposit(cEARN.client, signer, ME, ME, sum)).hash; saveBatch(b); }
    for (const r of rows) {
      if (r.payout_tx) continue;
      const s = part(r);
      const pvk = (await cEARN.client.confidentialBalance(r.user)).viewingPublicKey;
      const h = await sendPrivate(cEARN, r.user, s);
      db.prepare("UPDATE earn_requests SET payout = ?, payout_seal = ?, payout_tx = ? WHERE id = ?").run(s.toString(), JSON.stringify(seal(pvk, s)), h, r.id);
      stepReq(r.id, "done", { tx: h });
    }
    advance(b, "done");
    await rebalance().catch((e) => log("rebalance", e.message));
  }
}

async function redeemBatch(b) {
  const total = BigInt(b.total), d = b.data;
  if (b.status === "collecting") {
    await mergeIfNeeded(cEARN);
    const shares = total * SHARE_SCALE;
    d.assets ??= (await vault.previewRedeem(shares)).toString(); saveBatch(b);
    d.repayTxs = await ensureLiquidity(BigInt(d.assets));
    const before = await usdc.balanceOf(evm.address);
    d.redeemTx = await send(vault, "redeem", shares, evm.address, evm.address);
    d.assets = ((await usdc.balanceOf(evm.address)) - before).toString();
    advance(b, "out_of_vault", "out_of_vault", { tx: d.redeemTx, chain: "sepolia" });
  }
  if (b.status === "out_of_vault") {
    d.bridge ??= await quote("rev", BigInt(d.assets)); saveBatch(b);
    if (!d.payTx) { d.payTx = await send(usdc, "transfer", d.bridge.depositAddress, BigInt(d.assets)); saveBatch(b); await tp("/deposit/submit", { txHash: d.payTx, depositAddress: d.bridge.depositAddress }).catch(() => {}); }
    advance(b, "bridging", "bridging", { tx: d.payTx, chain: "sepolia" });
  }
  if (b.status === "bridging") { if (!(await pollBridge(b))) return; advance(b, "bridged"); }
  if (b.status === "bridged") {
    const out = BigInt(d.bridgeOut);
    if (!d.wrapTx) { d.wrapTx = (await submitDeposit(cUSDC.client, signer, ME, ME, out)).hash; saveBatch(b); }
    const rows = reqs("batch_id = ?", b.id);
    for (const r of rows) {
      if (r.payout_tx) continue;
      const v = (out * BigInt(r.amount)) / total;
      const pvk = (await cUSDC.client.confidentialBalance(r.user)).viewingPublicKey;
      const h = await sendPrivate(cUSDC, r.user, v);
      db.prepare("UPDATE earn_requests SET payout = ?, payout_seal = ?, payout_tx = ? WHERE id = ?").run(v.toString(), JSON.stringify(seal(pvk, v)), h, r.id);
      stepReq(r.id, "done", { tx: h });
    }
    advance(b, "done");
  }
}

let lastSample = 0;
async function sample() {
  if (now() - lastSample < SAMPLE) return;
  lastSample = now();
  await rebalance().catch((e) => log("rebalance", e.message));
  const s = await readStats();
  db.prepare("INSERT OR REPLACE INTO earn_stats (ts, total_assets, share_price, supply_apy, borrow_apy, utilization) VALUES (?,?,?,?,?,?)").run(now(), s.totalAssets, s.sharePrice, s.supplyApy, s.borrowApy, s.utilization);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function tick() {
  await sample().catch((e) => log("sample", e.message));
  await verifySubmitted();
  for (const [kind, run] of [["deposit", depositBatch], ["redeem", redeemBatch]]) {
    const b = openBatch(kind);
    if (!b) continue;
    try { await run(b); } catch (e) { b.note = String(e.message || e).slice(0, 300); saveBatch(b); log(kind, b.id, "error:", b.note); }
  }
}
log("batcher", ME, "vault", S.vault);
const ONCE = process.argv.includes("--once");
for (;;) {
  try { await tick(); } catch (e) { log("tick", e.message); }
  if (ONCE) break;
  await sleep(Number(process.env.EARN_TICK_MS || 10_000));
}
for (const p of Object.values(provers)) await p.destroy().catch(() => {});
