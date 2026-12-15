/**
 * Coffer market maker bot. Runs next to the Coffer server (started from src/instrumentation.ts) as the market maker
 * account in COFFER_MAKER_SECRET, so swaps get a quote in seconds and settle without anyone reviewing them.
 *
 * Loop (every ~1.5 s, through the server's own /api/swaps):
 *  - accepted swaps it quoted: open the taker's leg with the maker's viewing key, check it, settle at once;
 *  - new requests: open the sealed amount and minimum with the maker's viewing key and quote at the live /api/prices rate
 *    (raised to the taker's minimum when that is within 5% of the rate; otherwise declined, with a note in the log);
 *  - its open quotes: re-quote when its balance changed (each quote's payment proof spends the current balance) or the
 *    quote is close to running out;
 *  - housekeeping when idle: merge incoming funds, and top up any token that runs low from the Testnet faucets
 *    (Friendbot XLM, Tidepool USDC / USDT from the operator float, Coffer's test EURC / WBTC minted by the operator),
 *    then make the funds private.
 * Env: COFFER_MAKER_SECRET (required), COFFER_MAKER_FROM_LEDGER, COFFER_OPERATOR_SECRET (top-ups), COFFER_BOT_BASE_URL.
 */
import fs from "node:fs";
import path from "node:path";
import { Address, Asset, BASE_FEE, Contract, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import {
  ChainClient, CircuitProver, StateDivergedError, StateEngine, addressToField, buildRegisterWitness, buildTransferWitness, deriveKeys, deriveSk, encodeTransferData,
  keypairSigner, sep53Payload, skSigningMessage, submitDeposit, submitMerge, submitRegister,
} from "stellar-confidential-token-sdk";
import { JsonFileStore } from "stellar-confidential-token-sdk/state/json-store";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import * as core from "../src/lib/swap-core.ts";

const log = (...a) => console.log("[maker]", new Date().toISOString().slice(11, 19), ...a);
const SECRET = process.env.COFFER_MAKER_SECRET;
if (!SECRET) { log("not configured; market maker bot is off"); process.exit(0); }
const dep = JSON.parse(fs.readFileSync(new URL("../src/lib/deployment.json", import.meta.url), "utf8"));
const RPC = process.env.STELLAR_RPC_URL || "https://soroban-testnet.stellar.org", PASS = Networks.TESTNET;
const HORIZON = process.env.STELLAR_HORIZON_URL || "https://horizon-testnet.stellar.org";
const BASE = process.env.COFFER_BOT_BASE_URL || "http://127.0.0.1:" + (process.env.PORT || 3000);
const DATA = process.env.COFFER_DATA_DIR || (fs.existsSync("/data") ? "/data" : path.resolve(".data"));
const FROM = Number(process.env.COFFER_MAKER_FROM_LEDGER || dep.deployedLedger || 0);
const POLL = Number(process.env.COFFER_MAKER_POLL_MS || 1500);
const QUOTE_MS = 10 * 60_000, REQUOTE_LEFT_MS = 2 * 60_000, MAX_ABOVE_RATE = 1.05;
const OP_SECRET = process.env.COFFER_OPERATOR_SECRET;
const U = (n) => BigInt(Math.round(n * 1e7));
const fmt = (v) => (Number(v) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 7 });
const hex = (u) => Buffer.from(u).toString("hex");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(DATA, { recursive: true });

/** Balance it aims to keep private per token, and the level that triggers a top-up. */
const TARGET = { XLM: 5_000, USDC: 50_000, USDT: 50_000, EURC: 50_000, WBTC: 2 };
const LOW = 0.3;
const TOKENS = [
  { sym: "cXLM", code: "XLM", c: dep.token, u: dep.xlmSac, xlm: true },
  ...Object.entries(dep.testTokens).map(([k, v]) => ({ sym: "c" + k, code: k, c: v.confidential, u: v.underlying, issuer: v.issuer })),
];
const BY = Object.fromEntries(TOKENS.map((t) => [t.c, t]));
const server = new rpc.Server(RPC);
const kp = Keypair.fromSecret(SECRET), ME = kp.publicKey(), signer = keypairSigner(SECRET, PASS);
const provers = {};
const prover = (n) => (provers[n] ??= new CircuitProver(loadCircuit(n)));
for (const t of TOKENS) {
  t.client = new ChainClient({ rpcUrl: RPC, networkPassphrase: PASS, contracts: { token: t.c, verifier: dep.verifier, auditor: dep.auditor } });
  const root = kp.sign(Buffer.from(sep53Payload(skSigningMessage(t.c, ME))));
  t.keys = deriveKeys(deriveSk(new Uint8Array(root), t.c, ME).sk, addressToField(t.c));
  t.engine = new StateEngine({ client: t.client, store: new JsonFileStore(path.join(DATA, "maker-state-" + t.c + ".json")), keys: t.keys, address: ME, fromLedger: FROM });
  t.epoch = 0; // bumps whenever the spendable balance changes, which makes earlier quote proofs stale
}
const quotedAt = new Map(); // swap id -> epoch of tokenB when quoted
const skip = new Set();

async function sync(t) {
  try { return await t.engine.sync(); } catch (e) { if (e instanceof StateDivergedError && e.report?.spendableOk) return t.engine.current(); throw e; }
}
async function waitTx(hash) {
  for (let i = 0; i < 40; i++) { await sleep(1500); const g = await server.getTransaction(hash); if (g.status === "SUCCESS") return g; if (g.status === "FAILED") throw new Error("failed " + hash); }
  throw new Error("timeout " + hash);
}
async function api(p, body) {
  const r = await fetch(BASE + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(p.split("?")[0] + " " + r.status + " " + (j.error ?? ""));
  return j;
}
const sign = (action, id) => { const ts = Date.now(); return { ts, sig: hex(kp.sign(Buffer.from(core.swapMessagePayload(action, id, ts)))) }; };

let priceBook = { at: 0, p: {} };
async function prices() {
  if (Date.now() - priceBook.at < 30_000) return priceBook.p;
  const j = await api("/api/prices");
  const p = Object.fromEntries(Object.entries(j.prices ?? {}).map(([k, v]) => [k, v?.usd]).filter(([, v]) => typeof v === "number" && v > 0));
  priceBook = { at: Date.now(), p };
  return p;
}

/** A private payment proof from the maker's spendable balance on token t to "to". */
async function leg(t, to, amount) {
  const sp = await t.engine.spendableForProof();
  const rec = await t.client.confidentialBalance(to), me = await t.client.confidentialBalance(ME);
  const [kAudR, kAudS] = await Promise.all([t.client.auditorKey(rec.auditorId), t.client.auditorKey(me.auditorId)]);
  const wit = buildTransferWitness({ keys: t.keys, v: sp.v, r: sp.r, amount, pvkB: rec.viewingPublicKey, kAudR, kAudS });
  const { proof } = await prover("transfer").prove(wit.inputs);
  return encodeTransferData(wit, proof).toXDR("base64");
}

// ---- funding -------------------------------------------------------------------------------------------------
async function classic(k, ops) {
  const a = await server.getAccount(k.publicKey());
  const b = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS });
  ops.forEach((o) => b.addOperation(o));
  const tx = b.setTimeout(120).build(); tx.sign(k);
  const s = await server.sendTransaction(tx);
  if (s.status === "ERROR") throw new Error("rejected");
  return (await waitTx(s.hash), s.hash);
}
/** Public balance the maker can shield: Horizon for XLM and Tidepool assets (keeping 200 XLM for fees), the token contract otherwise. */
async function publicBalance(t) {
  if (!t.xlm && !t.issuer) {
    const a = await server.getAccount(ME);
    const tx = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(new Contract(t.u).call("balance", new Address(ME).toScVal())).setTimeout(60).build();
    const sim = await server.simulateTransaction(tx);
    return rpc.Api.isSimulationError(sim) ? 0n : BigInt(scValToNative(sim.result.retval));
  }
  const h = await (await fetch(HORIZON + "/accounts/" + ME)).json();
  const line = (h.balances ?? []).find((x) => (t.xlm ? x.asset_type === "native" : x.asset_code === t.code && x.asset_issuer === t.issuer));
  const v = line ? U(Number(line.balance)) - (t.xlm ? U(200) : 0n) : 0n;
  return v > 0n ? v : 0n;
}
/** Bring public funds onto the maker account from the Testnet faucets. */
async function faucet(t, amount) {
  if (t.xlm) {
    // Friendbot funds only new accounts: fund a throwaway account and merge it into the maker (about 10,000 XLM each).
    for (let got = 0n; got < amount; got += U(9_990)) {
      const tmp = Keypair.random();
      const r = await fetch("https://friendbot.stellar.org/?addr=" + tmp.publicKey());
      if (!r.ok) throw new Error("friendbot " + r.status);
      await classic(tmp, [Operation.accountMerge({ destination: ME })]);
    }
    return;
  }
  if (!OP_SECRET) throw new Error("no operator key for top-ups");
  const op = Keypair.fromSecret(OP_SECRET);
  if (t.issuer) {
    const h = await (await fetch(HORIZON + "/accounts/" + ME)).json();
    if (!h.balances?.some((b) => b.asset_code === t.code && b.asset_issuer === t.issuer)) await classic(kp, [Operation.changeTrust({ asset: new Asset(t.code, t.issuer) })]);
    await classic(op, [Operation.payment({ destination: ME, asset: new Asset(t.code, t.issuer), amount: (Number(amount) / 1e7).toFixed(7) })]);
  } else {
    const a = await server.getAccount(op.publicKey());
    let tx = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(new Contract(t.u).call("mint", new Address(ME).toScVal(), nativeToScVal(amount, { type: "i128" }))).setTimeout(120).build();
    tx = await server.prepareTransaction(tx); tx.sign(op);
    const s = await server.sendTransaction(tx);
    if (s.status === "ERROR") throw new Error("mint rejected");
    await waitTx(s.hash);
  }
}
async function ensureRegistered(t) {
  if (await t.client.confidentialBalance(ME)) return;
  const wit = buildRegisterWitness(t.keys, ME);
  const { proof } = await prover("register").prove(wit.inputs);
  const r = await submitRegister(t.client, signer, ME, 0, wit, proof);
  log("registered on", t.sym, r.hash);
}
/** Make sure at least "need" is spendable privately: merge, then top up from the faucet and shield. */
async function fund(t, need) {
  let st = await sync(t);
  if (st.receiving.v > 0n) { const r = await submitMerge(t.client, signer, ME); t.epoch++; log("merged", t.sym, r.hash); st = await sync(t); }
  if (st.spendable.v >= need) return st.spendable.v;
  const want = need - st.spendable.v + U(TARGET[t.code]);
  let pub = await publicBalance(t);
  if (pub < want) { await faucet(t, want - pub); log("faucet top-up", t.sym, fmt(want - pub)); pub = await publicBalance(t); }
  const amt = pub < want ? pub : want;
  if (amt > 0n) {
    const d = await submitDeposit(t.client, signer, ME, ME, amt);
    const m = await submitMerge(t.client, signer, ME);
    t.epoch++;
    log("shielded", fmt(amt), t.sym, d.hash, "merge", m.hash);
  }
  return (await sync(t)).spendable.v;
}

// ---- swaps ---------------------------------------------------------------------------------------------------
async function quote(s) {
  const ta = BY[s.tokenA], tb = BY[s.tokenB];
  const mine = core.openIntent(ta.keys.vk, s.seals.makers[ME]);
  if (!mine) throw new Error("can't open request");
  const p = await prices();
  const pa = p[ta.code], pb = p[tb.code];
  if (!pa || !pb) return decline(s, "no price for " + ta.code + "/" + tb.code);
  let amountB = (mine.amount * BigInt(Math.round(pa * 1e12))) / BigInt(Math.round(pb * 1e12));
  if (amountB < mine.min) {
    if (Number(mine.min) > Number(amountB) * MAX_ABOVE_RATE) return decline(s, "minimum " + fmt(mine.min) + " is more than 5% above the rate (" + fmt(amountB) + ")");
    amountB = mine.min;
  }
  if (amountB <= 0n) return decline(s, "amount too small");
  await fund(tb, amountB);
  const t0 = Date.now();
  const dataB = await leg(tb, s.taker, amountB);
  const takerPvk = (await tb.client.confidentialBalance(s.taker)).viewingPublicKey;
  const latest = (await server.getLatestLedger()).sequence;
  const ms = Math.min(QUOTE_MS, s.expiresAt - Date.now() + core.MAX_QUOTE_MS);
  await api("/api/swaps/" + s.id, {
    action: "quote", maker: ME, quoteId: core.newQuoteId(), dataB,
    quoteSeals: { taker: core.sealAmount(takerPvk, amountB), maker: core.sealAmount(tb.keys.PVK, amountB) },
    expiryLedger: latest + core.ledgersFor(ms), quoteExpiresAt: Date.now() + ms, ...sign("quote", s.id),
  });
  quotedAt.set(s.id, tb.epoch);
  log("quoted", s.id.slice(0, 8), fmt(mine.amount), ta.sym, "->", fmt(amountB), tb.sym, "proof", Date.now() - t0, "ms");
}
async function decline(s, why) {
  await api("/api/swaps/" + s.id, { action: "decline", maker: ME, ...sign("decline", s.id) });
  log("declined", s.id.slice(0, 8), why);
}
async function simulate(args, auth) {
  const acct = await server.getAccount(ME);
  const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(Operation.invokeContractFunction({ contract: dep.swap.contract, function: "settle", args, ...(auth ? { auth } : {}) })).setTimeout(180).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error("sim " + String(sim.error).slice(0, 200));
  return { tx, sim };
}
const who = (e) => (e.credentials().switch().name === "sorobanCredentialsAddress" ? Address.fromScAddress(e.credentials().address().address()).toString() : "source");
async function settle(s) {
  const ta = BY[s.tokenA], tb = BY[s.tokenB];
  const mine = core.openIntent(ta.keys.vk, s.seals.makers[ME]);
  const gets = core.openLeg(ta.keys.vk, s.dataA);
  if (!mine || gets === null || gets < mine.amount) { skip.add(s.id + s.dataA); log("taker leg check failed", s.id.slice(0, 8)); return; }
  const t0 = Date.now();
  const args = core.settleArgs({ quoteId: s.quoteId, expiryLedger: s.quoteExpiryLedger, taker: s.taker, tokenA: s.tokenA, dataA: s.dataA, maker: ME, tokenB: s.tokenB, dataB: s.dataB });
  const first = await simulate(args);
  const takerAuth = xdr.SorobanAuthorizationEntry.fromXDR(s.takerAuth, "base64");
  const { tx, sim } = await simulate(args, first.sim.result.auth.map((e) => (who(e) === s.taker ? takerAuth : e)));
  const ready = rpc.assembleTransaction(tx, sim).build();
  ready.sign(kp);
  const r = await api("/api/swaps/" + s.id, { action: "settle", maker: ME, xdr: ready.toXDR() });
  tb.epoch++;
  quotedAt.delete(s.id);
  log("settle", s.id.slice(0, 8), r.status, r.settleTx ?? "", Date.now() - t0, "ms");
}

async function tick() {
  const { asMaker } = await api("/api/swaps?address=" + ME);
  const mine = asMaker.filter((s) => s.maker === ME);
  for (const s of mine.filter((x) => x.status === "accepted" && !skip.has(x.id + x.dataA))) {
    await settle(s).catch((e) => { tb_bump(s); log("settle error", s.id.slice(0, 8), e.message); });
  }
  for (const s of asMaker.filter((x) => x.status === "posted" && !skip.has(x.id))) {
    await quote(s).catch((e) => { skip.add(s.id); log("quote error", s.id.slice(0, 8), e.message); setTimeout(() => skip.delete(s.id), 30_000); });
  }
  for (const s of mine.filter((x) => x.status === "quoted")) {
    const stale = quotedAt.get(s.id) !== BY[s.tokenB].epoch;
    const ending = s.quoteExpiresAt - Date.now() < REQUOTE_LEFT_MS && s.expiresAt - Date.now() > REQUOTE_LEFT_MS;
    if (stale || ending) await quote(s).catch((e) => log("re-quote error", s.id.slice(0, 8), e.message));
  }
  // Housekeeping only on tokens with no open quote, since merging or shielding makes open quote proofs stale.
  const busy = new Set(mine.filter((x) => x.status === "quoted" || x.status === "accepted" || x.status === "settling").map((x) => x.tokenB));
  if (Date.now() - lastHouse > 60_000) {
    lastHouse = Date.now();
    for (const t of TOKENS) if (!busy.has(t.c)) await fund(t, U(TARGET[t.code] * LOW)).catch((e) => log("top-up error", t.sym, e.message));
  }
}
const tb_bump = (s) => { const t = BY[s.tokenB]; if (t) t.epoch++; };
let lastHouse = 0;

log("market maker", ME, "base", BASE);
for (const t of TOKENS) await ensureRegistered(t).catch((e) => log("register error", t.sym, e.message));
let stop = false;
process.on("SIGTERM", () => { stop = true; });
while (!stop) {
  await tick().catch((e) => log("tick", e.message));
  await sleep(POLL);
}
for (const p of Object.values(provers)) await p.destroy().catch(() => {});
