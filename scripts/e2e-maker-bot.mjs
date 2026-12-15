/**
 * Live test of the market maker bot: the test taker posts a request and the script times how long the bot takes to
 * quote it, then accepts and times the automatic settlement. Nothing here acts as the maker.
 *   node scripts/e2e-maker-bot.mjs [baseUrl] [sellSym] [buySym] [amount]
 * Results go to ../coffer-secrets/maker-bot-e2e.json.
 */
import fs from "node:fs";
import { Address, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import {
  ChainClient, CircuitProver, MemoryStore, StateEngine, addressToField, buildRegisterWitness, buildTransferWitness, deriveKeys, deriveSk, encodeTransferData,
  keypairSigner, sep53Payload, skSigningMessage, submitDeposit, submitMerge, submitRegister,
} from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import * as core from "../src/lib/swap-core.ts";

const BASE = process.argv[2] || "https://coffer-production-3f30a51f.up.railway.app";
const RPC = "https://soroban-testnet.stellar.org", PASS = Networks.TESTNET;
const dep = JSON.parse(fs.readFileSync(new URL("../src/lib/deployment.json", import.meta.url), "utf8"));
const SECRETS = process.env.COFFER_SECRETS_DIR || new URL("../../coffer-secrets/", import.meta.url).pathname;
const opSecret = JSON.parse(fs.readFileSync(SECRETS + "testnet.json", "utf8")).operatorSecret;
const TOKENS = [
  { sym: "cXLM", c: dep.token, u: dep.xlmSac, xlm: true },
  ...Object.entries(dep.testTokens).map(([k, v]) => ({ sym: "c" + k, c: v.confidential, u: v.underlying, code: k, issuer: v.issuer })),
];
const T = Object.fromEntries(TOKENS.map((t) => [t.sym, t]));
const SWAP = dep.swap.contract;
const server = new rpc.Server(RPC);
const clients = Object.fromEntries(TOKENS.map((t) => [t.c, new ChainClient({ rpcUrl: RPC, networkPassphrase: PASS, contracts: { token: t.c, verifier: dep.verifier, auditor: dep.auditor } })]));
const provers = { register: new CircuitProver(loadCircuit("register")), transfer: new CircuitProver(loadCircuit("transfer")) };
const out = { base: BASE, swapContract: SWAP, txs: {}, paths: {} };
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const U = (n) => BigInt(Math.round(n * 1e7));
const hex = (u) => Buffer.from(u).toString("hex");

async function waitTx(hash) {
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const g = await server.getTransaction(hash);
    if (g.status === "SUCCESS") return g;
    if (g.status === "FAILED") throw new Error("failed " + hash);
  }
  throw new Error("timeout " + hash);
}

/** Same key derivation as the Coffer app (wallet signature over the SEP-53 sk message), so the app can open these wallets too. */
function wallet(secret, fromLedger) {
  const kp = Keypair.fromSecret(secret);
  const addr = kp.publicKey();
  const per = {};
  for (const t of TOKENS) {
    const root = kp.sign(Buffer.from(sep53Payload(skSigningMessage(t.c, addr))));
    const keys = deriveKeys(deriveSk(new Uint8Array(root), t.c, addr).sk, addressToField(t.c));
    per[t.c] = { keys, engine: new StateEngine({ client: clients[t.c], store: new MemoryStore(), keys, address: addr, fromLedger }) };
  }
  return { kp, addr, signer: keypairSigner(secret, PASS), per };
}

async function classicTx(kp, operation) {
  const a = await server.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(operation).setTimeout(120).build();
  tx.sign(kp);
  const s = await server.sendTransaction(tx);
  if (s.status === "ERROR") throw new Error("classic tx rejected");
  return waitTx(s.hash);
}

async function ensureReady(w, label, fund) {
  for (const t of TOKENS) {
    const c = clients[t.c];
    if (!(await c.confidentialBalance(w.addr))) {
      const wit = buildRegisterWitness(w.per[t.c].keys, w.addr);
      const { proof } = await provers.register.prove(wit.inputs);
      const r = await submitRegister(c, w.signer, w.addr, 0, wit, proof);
      log(label, "registered", t.sym, r.hash);
    }
  }
  for (const [sym, amt] of Object.entries(fund)) {
    const t = T[sym];
    const st = await w.per[t.c].engine.sync();
    if (st.spendable.v >= U(amt) / 2n) continue;
    if (!t.xlm) {
      const op = Keypair.fromSecret(opSecret);
      const s = await server.getAccount(op.publicKey());
      if (t.issuer) {
        // Tidepool USDC / USDT (classic assets): trustline, then a payment from the operator's float.
        const asset = new Asset(t.code, t.issuer);
        const h = await (await fetch("https://horizon-testnet.stellar.org/accounts/" + w.addr)).json();
        if (!h.balances?.some((b) => b.asset_code === t.code && b.asset_issuer === t.issuer)) await classicTx(w.kp, Operation.changeTrust({ asset }));
        await classicTx(op, Operation.payment({ destination: w.addr, asset, amount: String(amt) }));
      } else {
        let tx = new TransactionBuilder(s, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(new Contract(t.u).call("mint", new Address(w.addr).toScVal(), nativeToScVal(U(amt), { type: "i128" }))).setTimeout(120).build();
        tx = await server.prepareTransaction(tx); tx.sign(op);
        await waitTx((await server.sendTransaction(tx)).hash);
      }
    }
    await submitDeposit(clients[t.c], w.signer, w.addr, w.addr, U(amt));
    await submitMerge(clients[t.c], w.signer, w.addr);
    log(label, "funded", sym, amt);
  }
}

async function leg(w, token, to, amount) {
  const c = clients[token];
  const st = await w.per[token].engine.sync();
  if (st.receiving.v > 0n) { await submitMerge(c, w.signer, w.addr); await w.per[token].engine.sync(); }
  const sp = await w.per[token].engine.spendableForProof();
  const rec = await c.confidentialBalance(to), me = await c.confidentialBalance(w.addr);
  const [kAudR, kAudS] = await Promise.all([c.auditorKey(rec.auditorId), c.auditorKey(me.auditorId)]);
  const wit = buildTransferWitness({ keys: w.per[token].keys, v: sp.v, r: sp.r, amount, pvkB: rec.viewingPublicKey, kAudR, kAudS });
  const { proof } = await provers.transfer.prove(wit.inputs);
  return encodeTransferData(wit, proof).toXDR("base64");
}

async function api(path, body) {
  const r = await fetch(BASE + path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
  const j = await r.json();
  if (!r.ok) throw new Error(path + " " + r.status + " " + j.error);
  return j;
}
const sign = (w, action, id) => { const ts = Date.now(); return { ts, sig: hex(w.kp.sign(Buffer.from(core.swapMessagePayload(action, id, ts)))) }; };

async function post(taker, maker, sellSym, buySym, amount, min, minutes = 30) {
  const id = crypto.randomUUID();
  const a = T[sellSym].c;
  const makerPvk = (await clients[a].confidentialBalance(maker.addr)).viewingPublicKey;
  const seals = { taker: core.sealIntent(taker.per[a].keys.PVK, amount, min), makers: { [maker.addr]: core.sealIntent(makerPvk, amount, min) } };
  return api("/api/swaps", { id, taker: taker.addr, tokenA: a, tokenB: T[buySym].c, seals, expiresAt: Date.now() + minutes * 60_000, ...sign(taker, "post", id) });
}

async function simulate(source, args, auth) {
  const acct = await server.getAccount(source);
  const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(Operation.invokeContractFunction({ contract: SWAP, function: "settle", args, ...(auth ? { auth } : {}) })).setTimeout(180).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error("sim " + sim.error.slice(0, 400));
  return { tx, sim };
}
const who = (e) => (e.credentials().switch().name === "sorobanCredentialsAddress" ? Address.fromScAddress(e.credentials().address().address()).toString() : "source");

async function accept(taker, s) {
  const mine = core.openIntent(taker.per[s.tokenA].keys.vk, s.seals.taker);
  const gets = core.openLeg(taker.per[s.tokenB].keys.vk, s.dataB);
  const quoted = core.openSealed(taker.per[s.tokenB].keys.vk, s.quoteSeals.taker);
  log("taker opened maker leg:", gets, "quoted:", quoted, "min:", mine.min);
  if (gets === null || gets < mine.min || gets !== quoted) throw new Error("maker leg check failed");
  const dataA = await leg(taker, s.tokenA, s.maker, mine.amount);
  const args = core.settleArgs({ quoteId: s.quoteId, expiryLedger: s.quoteExpiryLedger, taker: s.taker, tokenA: s.tokenA, dataA, maker: s.maker, tokenB: s.tokenB, dataB: s.dataB });
  const { sim } = await simulate(dep.operator, args);
  const entry = sim.result.auth.find((e) => who(e) === taker.addr);
  const { payload } = core.authPreimage(entry, PASS, s.quoteExpiryLedger);
  const sig = hex(taker.kp.sign(Buffer.from(payload, "hex")));
  const takerAuth = core.attachSignature(entry, taker.addr, s.quoteExpiryLedger, sig).toXDR("base64");
  return api("/api/swaps/" + s.id, { action: "accept", taker: taker.addr, dataA, takerAuth });
}


const [, , , SELL = "cUSDC", BUY = "cXLM", AMT = "2"] = process.argv;
const poll = async (id, ok, ms = 180_000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const j = await api("/api/swaps/" + id);
    const s = j.swap ?? j;
    if (ok(s)) return s;
    if (["declined", "cancelled", "expired"].includes(s.status)) throw new Error("swap " + s.status + " " + JSON.stringify(s.events?.slice(-1)));
    await new Promise((r) => setTimeout(r, 700));
  }
  throw new Error("timeout waiting on " + id);
};
try {
  const sec = JSON.parse(fs.readFileSync(SECRETS + "swap-test.json", "utf8"));
  const taker = wallet(sec.taker, sec.fromLedger), maker = { addr: Keypair.fromSecret(sec.maker).publicKey() };
  await ensureReady(taker, "taker", { [SELL]: Math.max(Number(AMT) * 3, 10) });
  // makerPvk lookup in post() needs only maker.addr
  const amount = U(Number(AMT));
  const res = { base: BASE, sell: SELL, buy: BUY, amount: AMT };
  const t0 = Date.now();
  const posted = await post(taker, maker, SELL, BUY, amount, 1n, 30);
  const s0 = posted.swap ?? posted;
  log("posted", s0.id);
  const q = await poll(s0.id, (s) => s.status === "quoted");
  res.quoteSeconds = (Date.now() - t0) / 1000;
  const quoted = core.openSealed(taker.per[q.tokenB].keys.vk, q.quoteSeals.taker);
  log("quote arrived after", res.quoteSeconds, "s:", Number(quoted) / 1e7, BUY);
  res.quoted = (Number(quoted) / 1e7).toString();
  const t1 = Date.now();
  await accept(taker, q);
  log("accepted");
  const done = await poll(s0.id, (s) => s.status === "settled");
  res.settleSeconds = (Date.now() - t1) / 1000;
  res.totalSeconds = (Date.now() - t0) / 1000;
  res.id = s0.id; res.settleTx = done.settleTx; res.timeline = done.events.map((e) => e.s + "@" + new Date(e.at).toISOString().slice(11, 19));
  log("settled after", res.settleSeconds, "s", done.settleTx);
  fs.writeFileSync(SECRETS + "maker-bot-e2e.json", JSON.stringify(res, null, 2));
  console.log(JSON.stringify(res, null, 2));
} catch (e) { console.error("FAILED", e.message); process.exitCode = 1; }
for (const p of Object.values(provers)) await p.destroy?.().catch(() => {});
process.exit();
