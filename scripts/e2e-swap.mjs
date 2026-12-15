/**
 * End-to-end test of Coffer's confidential RFQ swap against a running Coffer (default: the live app).
 *   node scripts/e2e-swap.mjs [baseUrl]
 * Uses two Testnet test wallets (taker + market maker) kept in ../coffer-secrets/swap-test.json (created on the
 * first run, funded and registered on all five confidential tokens). Paths covered: post -> quote -> accept ->
 * settle; post -> decline; post -> quote -> cancel; post -> quote -> expire.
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

async function quote(maker, s, amountB, ms = 20 * 60_000) {
  const mine = core.openIntent(maker.per[s.tokenA].keys.vk, s.seals.makers[maker.addr]);
  if (!mine) throw new Error("maker can't open intent");
  const dataB = await leg(maker, s.tokenB, s.taker, amountB);
  const takerPvk = (await clients[s.tokenB].confidentialBalance(s.taker)).viewingPublicKey;
  const latest = (await server.getLatestLedger()).sequence;
  return { mine, swap: await api("/api/swaps/" + s.id, {
    action: "quote", maker: maker.addr, quoteId: core.newQuoteId(), dataB,
    quoteSeals: { taker: core.sealAmount(takerPvk, amountB), maker: core.sealAmount(maker.per[s.tokenB].keys.PVK, amountB) },
    expiryLedger: latest + core.ledgersFor(ms), quoteExpiresAt: Date.now() + ms, ...sign(maker, "quote", s.id),
  }) };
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

async function settle(maker, s) {
  const mine = core.openIntent(maker.per[s.tokenA].keys.vk, s.seals.makers[maker.addr]);
  const gets = core.openLeg(maker.per[s.tokenA].keys.vk, s.dataA);
  log("maker opened taker leg:", gets, "intent amount:", mine.amount);
  if (gets === null || gets < mine.amount) throw new Error("taker leg check failed");
  const args = core.settleArgs({ quoteId: s.quoteId, expiryLedger: s.quoteExpiryLedger, taker: s.taker, tokenA: s.tokenA, dataA: s.dataA, maker: maker.addr, tokenB: s.tokenB, dataB: s.dataB });
  const first = await simulate(maker.addr, args);
  const ta = xdr.SorobanAuthorizationEntry.fromXDR(s.takerAuth, "base64");
  const auth = first.sim.result.auth.map((e) => (who(e) === s.taker ? ta : e));
  const { tx, sim } = await simulate(maker.addr, args, auth);
  out.settleCost = { instructions: sim.transactionData.build().resources().instructions(), minResourceFee: sim.minResourceFee };
  const ready = rpc.assembleTransaction(tx, sim).build();
  ready.sign(maker.kp);
  return api("/api/swaps/" + s.id, { action: "settle", maker: maker.addr, xdr: ready.toXDR() });
}

try {
  const f = SECRETS + "swap-test.json";
  let sec = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
  if (!sec) {
    const mk = Keypair.random(), tk = Keypair.random();
    for (const k of [mk, tk]) { const r = await fetch("https://friendbot.stellar.org/?addr=" + k.publicKey()); if (!r.ok) throw new Error("friendbot " + r.status); }
    sec = { maker: mk.secret(), taker: tk.secret(), fromLedger: (await server.getLatestLedger()).sequence - 5 };
    fs.writeFileSync(f, JSON.stringify(sec), { mode: 0o600 });
    log("created test wallets");
  }
  const maker = wallet(sec.maker, sec.fromLedger), taker = wallet(sec.taker, sec.fromLedger);
  out.maker = maker.addr; out.taker = taker.addr;
  log("maker", maker.addr, "taker", taker.addr);
  await ensureReady(maker, "maker", { cXLM: 500, cUSDC: 50000, cEURC: 500, cWBTC: 1, cUSDT: 50000 });
  await ensureReady(taker, "taker", { cUSDC: 100, cXLM: 100 });
  const cfg = await api("/api/swaps?address=" + maker.addr);
  if (!cfg.isMaker) throw new Error("set COFFER_MAKER_ADDRESSES=" + maker.addr + " on the server first");

  // 1) Happy path: sell 2 cUSDC for at least 7 cXLM; maker quotes 8 cXLM.
  let s = await post(taker, maker, "cUSDC", "cXLM", U(2), U(7));
  log("posted", s.id, s.status);
  const inMakerView = (await api("/api/swaps?address=" + maker.addr)).asMaker.some((x) => x.id === s.id);
  const q = await quote(maker, s, U(8)); s = q.swap;
  log("maker read intent:", q.mine, "->", s.status);
  s = await accept(taker, s); log("accepted", s.status);
  s = await settle(maker, s); log("settle ->", s.status, s.settleTx);
  out.paths.settled = { id: s.id, status: s.status, tx: s.settleTx, timeline: s.events.map((e) => e.s), inMakerView };
  if (s.status !== "settled") throw new Error("not settled: " + JSON.stringify(s.events.at(-1)));
  // replay of the same settlement must be rejected on chain
  const rp = await simulate(maker.addr, core.settleArgs({ quoteId: s.quoteId, expiryLedger: s.quoteExpiryLedger, taker: s.taker, tokenA: s.tokenA, dataA: s.dataA, maker: maker.addr, tokenB: s.tokenB, dataB: s.dataB })).then(() => "UNEXPECTED SUCCESS", (e) => String(e.message).slice(0, 160));
  out.paths.settled.replay = rp;

  // 2) Declined.
  let d = await post(taker, maker, "cXLM", "cEURC", U(5), U(1));
  d = await api("/api/swaps/" + d.id, { action: "decline", maker: maker.addr, ...sign(maker, "decline", d.id) });
  out.paths.declined = { id: d.id, status: d.status, timeline: d.events.map((e) => e.s) };
  log("declined path", d.status);

  // 3) Cancelled after a quote.
  let c = await post(taker, maker, "cUSDC", "cUSDT", U(1), U(0.9));
  c = (await quote(maker, c, U(0.99))).swap;
  c = await api("/api/swaps/" + c.id, { action: "cancel", taker: taker.addr, ...sign(taker, "cancel", c.id) });
  out.paths.cancelled = { id: c.id, status: c.status, timeline: c.events.map((e) => e.s) };
  log("cancelled path", c.status);

  // 4) Quote expires.
  let x = await post(taker, maker, "cUSDC", "cXLM", U(1), U(3));
  x = (await quote(maker, x, U(4), 45_000)).swap;
  log("waiting for quote to expire…");
  await new Promise((r) => setTimeout(r, 50_000));
  x = await api("/api/swaps/" + x.id);
  out.paths.expired = { id: x.id, status: x.status, timeline: x.events.map((e) => e.s) };
  log("expired path", x.status);

  // 5) Privacy: the public API returns only sealed amounts.
  const pub = await api("/api/swaps/" + s.id);
  out.privacy = { plaintextAmountInApi: JSON.stringify(pub).includes('"amount":"') || /"amount":\d/.test(JSON.stringify(pub)) };
} catch (e) {
  out.error = e instanceof Error ? String(e.stack) : JSON.stringify(e, (k, v) => (typeof v === "bigint" ? v.toString() : v));
} finally {
  await Promise.all(Object.values(provers).map((p) => p.destroy()));
  fs.writeFileSync(SECRETS + "swap-e2e-result.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  process.exit(out.error ? 1 : 0);
}
