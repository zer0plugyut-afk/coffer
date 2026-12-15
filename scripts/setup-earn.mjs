/**
 * One-time setup for Coffer Earn (idempotent). Secrets live in /workspace/coffer-secrets (never printed).
 *  Stellar Testnet: a dedicated Earn batcher account, Tidepool USDC trustlines, a faucet float on the operator,
 *  the EARN share token (Coffer test token, batcher is admin) and its confidential wrapper cEARN, batcher registered
 *  on cUSDC (Tidepool) and cEARN.  Sepolia: a dedicated Coffer Earn wallet, funded with a little ETH and made a
 *  minter of Tidepool's test USDC/USDT (for the liquidity top-up). Public ids go to src/lib/deployment.json "earn".
 */
import fs from "node:fs";
import crypto from "node:crypto";
import { Address, Asset, BASE_FEE, Contract, Horizon, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { ChainClient, CircuitProver, addressToField, buildRegisterWitness, deriveKeys, deriveSk, keypairSigner, sep53Payload, skSigningMessage, submitRegister } from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";
import { ethers } from "ethers";

const OUT = "src/lib/deployment.json";
const SEC = "/workspace/coffer-secrets/";
const PASS = Networks.TESTNET, RPC = "https://soroban-testnet.stellar.org";
const server = new rpc.Server(RPC), hz = new Horizon.Server("https://horizon-testnet.stellar.org");
const dep = JSON.parse(fs.readFileSync(OUT, "utf8"));
const save = () => fs.writeFileSync(OUT, JSON.stringify(dep, null, 2) + "\n");
const op = Keypair.fromSecret(JSON.parse(fs.readFileSync(SEC + "testnet.json", "utf8")).operatorSecret);
const earnFile = SEC + "earn.json";
const sec = fs.existsSync(earnFile) ? JSON.parse(fs.readFileSync(earnFile, "utf8")) : {};
const saveSec = () => fs.writeFileSync(earnFile, JSON.stringify(sec, null, 2), { mode: 0o600 });
const ISSUER = "GDXABUSRHP4YA5CELHLNJQ4M3TX2BSJ6PEMDFCG2RA4PQLAQLRMFFQAN";
const USDC = new Asset("USDC", ISSUER);
const E = (dep.earn ??= {});
Object.assign(E, { usdcIssuer: ISSUER, usdcSac: "CAUCAPON6T6IQXLTBPRFAOZY2G2TX7IXG4DXL36IDPDIH5I7WMSVP6GK", cUsdc: "CCZSS76R3KT3DFA7HX37L3UUMKVCB6OP4QPLVYPRVQNYVFGXU36MIDWE" });
const log = (...a) => console.log(...a);

async function waitTx(h) { for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 1500)); const g = await server.getTransaction(h); if (g.status === "SUCCESS") return g; if (g.status === "FAILED") throw new Error("failed " + h); } throw new Error("timeout " + h); }
async function soroban(kp, operation) {
  const a = await server.getAccount(kp.publicKey());
  let tx = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(operation).setTimeout(120).build();
  tx = await server.prepareTransaction(tx); tx.sign(kp);
  const s = await server.sendTransaction(tx); if (s.status === "ERROR") throw new Error("rejected");
  const g = await waitTx(s.hash); return { hash: s.hash, ret: g.returnValue };
}
async function classic(kp, ops) {
  const a = await hz.loadAccount(kp.publicKey());
  const b = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }); ops.forEach((o) => b.addOperation(o));
  const tx = b.setTimeout(60).build(); tx.sign(kp); return (await hz.submitTransaction(tx)).hash;
}
const hasTrust = async (g) => (await hz.loadAccount(g)).balances.some((b) => b.asset_code === "USDC" && b.asset_issuer === ISSUER);

// 1. batcher account
if (!sec.batcherSecret) { sec.batcherSecret = Keypair.random().secret(); saveSec(); }
const batcher = Keypair.fromSecret(sec.batcherSecret);
E.batcher = batcher.publicKey();
try { await hz.loadAccount(E.batcher); } catch { const r = await fetch("https://friendbot.stellar.org/?addr=" + E.batcher); if (!r.ok) throw new Error("friendbot"); log("batcher funded"); }
for (const kp of [op, batcher]) if (!(await hasTrust(kp.publicKey()))) log("trustline", kp.publicKey().slice(0, 6), await classic(kp, [Operation.changeTrust({ asset: USDC })]));
// 2. faucet float on the operator
const opBal = (await hz.loadAccount(op.publicKey())).balances.find((b) => b.asset_code === "USDC" && b.asset_issuer === ISSUER);
if (Number(opBal?.balance ?? 0) < 100000) {
  const issuer = Keypair.fromSecret(fs.readFileSync("/workspace/tidepool/.secrets/stellar-issuer.key", "utf8").trim());
  E.floatTx = await classic(issuer, [Operation.payment({ destination: op.publicKey(), asset: USDC, amount: "1000000" })]);
  log("faucet float", E.floatTx);
}
save();
// 3. EARN share token + cEARN
if (!E.shareUnderlying) {
  const r = await soroban(batcher, Operation.createCustomContract({ address: new Address(E.batcher), wasmHash: Buffer.from(dep.testTokenWasmHash, "hex"), salt: crypto.randomBytes(32),
    constructorArgs: [new Address(E.batcher).toScVal(), nativeToScVal("Coffer Earn Share", { type: "string" }), nativeToScVal("EARN", { type: "string" }), nativeToScVal(7, { type: "u32" })] }));
  E.shareUnderlying = Address.fromScVal(r.ret).toString(); E.shareUnderlyingTx = r.hash; save(); log("EARN", E.shareUnderlying);
}
if (!E.cEarn) {
  const r = await soroban(batcher, new Contract(dep.factory).call("deploy_vanilla_token", new Address(E.shareUnderlying).toScVal(), new Address(dep.verifier).toScVal(), new Address(dep.auditor).toScVal(), xdr.ScVal.scvU32(Math.floor(Math.random() * 2 ** 31))));
  E.cEarn = Address.fromScVal(r.ret).toString(); E.cEarnTx = r.hash; save(); log("cEARN", E.cEarn);
}
// 4. batcher registers on both confidential tokens (same key derivation as the app)
const prover = new CircuitProver(loadCircuit("register"));
for (const t of [E.cUsdc, E.cEarn]) {
  const c = new ChainClient({ rpcUrl: RPC, networkPassphrase: PASS, contracts: { token: t, verifier: dep.verifier, auditor: dep.auditor } });
  if (await c.confidentialBalance(E.batcher)) continue;
  const root = batcher.sign(Buffer.from(sep53Payload(skSigningMessage(t, E.batcher))));
  const keys = deriveKeys(deriveSk(new Uint8Array(root), t, E.batcher).sk, addressToField(t));
  const w = buildRegisterWitness(keys, E.batcher); const { proof } = await prover.prove(w.inputs);
  log("registered", t.slice(0, 6), (await submitRegister(c, keypairSigner(sec.batcherSecret, PASS), E.batcher, 0, w, proof)).hash);
}
await prover.destroy();
E.fromLedger ??= (await server.getLatestLedger()).sequence - 200;
// 5. Sepolia wallet
const evm = JSON.parse(fs.readFileSync("/workspace/coffer-earn-evm/deployment.sepolia.json", "utf8"));
if (!sec.evmKey) { sec.evmKey = ethers.Wallet.createRandom().privateKey; saveSec(); }
const p = new ethers.JsonRpcProvider("https://eth-sepolia.g.alchemy.com/v2/" + process.env.ALCHEMY_API_KEY, 11155111, { staticNetwork: true });
const me = new ethers.Wallet(sec.evmKey, p), tp = new ethers.Wallet(fs.readFileSync(SEC + "sepolia-tidepool.key", "utf8").trim(), p);
E.evmWallet = me.address;
if ((await p.getBalance(me.address)) < ethers.parseEther("0.02")) { const t = await tp.sendTransaction({ to: me.address, value: ethers.parseEther("0.05") }); await t.wait(); E.evmFundTx = t.hash; log("evm funded", t.hash); }
for (const [k, a] of [["usdc", evm.contracts.usdc], ["usdt", evm.contracts.usdt]]) {
  const c = new ethers.Contract(a, ["function isMinter(address) view returns (bool)", "function setMinter(address,bool)"], tp);
  if (!(await c.isMinter(me.address))) { const t = await c.setMinter(me.address, true); await t.wait(); E[k + "MinterTx"] = t.hash; log("minter", k, t.hash); }
}
E.sepolia = { chainId: 11155111, ...evm.contracts, market: evm.market };
save();
log("done", JSON.stringify({ batcher: E.batcher, cEarn: E.cEarn, evmWallet: E.evmWallet }));
