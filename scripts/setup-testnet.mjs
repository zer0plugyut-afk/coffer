/**
 * One-time Coffer setup on Stellar Testnet. Idempotent: re-running reuses what already exists.
 *
 *   1. An operator account (Friendbot-funded). It manages Coffer's auditor registry.
 *   2. Coffer's auditor registry: a fresh instance of OpenZeppelin's ConfidentialAuditor example (the same wasm the
 *      OpenZeppelin testnet demo runs), admin = manager = operator. Auditor id 0 = Coffer's Testnet auditor.
 *   3. cXLM: a vanilla confidential token over native XLM, deployed through the OpenZeppelin demo factory, using the
 *      shared verifier registry and Coffer's auditor registry.
 *   4. The Coffer Safe wasm (contracts/coffer-safe), uploaded so Safes can be deployed from its hash.
 *
 * Secrets go to SECRETS_FILE (outside the app folder, never printed). Public addresses go to src/lib/deployment.json.
 * Usage: node scripts/setup-testnet.mjs
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { Address, Contract, Keypair, Networks, Operation, TransactionBuilder, BASE_FEE, rpc, xdr, StrKey, hash } from "@stellar/stellar-sdk";
import { H, pointToBytes, randomScalar, scalarMul, toHex32, fromHex } from "stellar-confidential-token-sdk";

const RPC_URL = process.env.RPC_URL || "https://soroban-testnet.stellar.org";
const SECRETS_FILE = process.env.SECRETS_FILE || "/workspace/coffer-secrets/testnet.json";
const OUT = "src/lib/deployment.json";
const DEMO = {
  verifier: "CAN45PFA5CVUCU3JB77IE2JNWNTRCDWMRNG55U452L3N2IOCAGOLTUVQ",
  auditor: "CBQZRK72Y6KJ5DR4CUHKLHMHIKBMOZNSYTWHRUQPEXA35PRCBMSPBZTW",
  factory: "CAWPCXMW47UET5Z4N5T44PRDGAY6CZVP2O2JDEBL7YWEUHJGQ2BR4L6R",
  xlmSac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
};
const server = new rpc.Server(RPC_URL);
const secrets = existsSync(SECRETS_FILE) ? JSON.parse(readFileSync(SECRETS_FILE, "utf8")) : {};
const out = existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
const save = () => {
  writeFileSync(SECRETS_FILE, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
};

async function send(kp, op) {
  const src = await server.getAccount(kp.publicKey());
  const tx = new TransactionBuilder(src, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(op).setTimeout(120).build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(kp);
  const s = await server.sendTransaction(prepared);
  if (s.status === "ERROR") throw new Error(`send failed: ${JSON.stringify(s.errorResult)}`);
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const r = await server.getTransaction(s.hash);
    if (r.status === "SUCCESS") return { hash: s.hash, ret: r.returnValue };
    if (r.status === "FAILED") throw new Error(`tx failed ${s.hash}`);
  }
  throw new Error("timeout");
}

async function wasmHashOf(contractId) {
  const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: new Address(contractId).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent(),
  }));
  const r = await server.getLedgerEntries(key);
  return r.entries[0].val.contractData().val().instance().executable().wasmHash();
}

// 1. operator
if (!secrets.operatorSecret) secrets.operatorSecret = Keypair.random().secret();
const op = Keypair.fromSecret(secrets.operatorSecret);
out.operator = op.publicKey();
save();
await fetch(`https://friendbot.stellar.org/?addr=${op.publicKey()}`).catch(() => {});
console.log("operator", op.publicKey());

const latest = (await server.getLatestLedger()).sequence;

// 2. auditor registry
if (!out.auditor) {
  const wasmHash = await wasmHashOf(DEMO.auditor);
  const a = new Address(op.publicKey()).toScVal();
  const r = await send(op, Operation.createCustomContract({ address: new Address(op.publicKey()), wasmHash, salt: randomBytes(32), constructorArgs: [a, a] }));
  out.auditor = Address.fromScVal(r.ret).toString();
  out.deployedAtLedger = latest;
  save();
  console.log("auditor registry", out.auditor, r.hash);
}
if (!secrets.auditor0) {
  const k = randomScalar();
  const r = await send(op, new Contract(out.auditor).call("register_key", xdr.ScVal.scvU32(0), xdr.ScVal.scvBytes(Buffer.from(pointToBytes(scalarMul(k, H)))), new Address(op.publicKey()).toScVal()));
  secrets.auditor0 = toHex32(k);
  save();
  console.log("auditor id 0 registered", r.hash);
}

// 3. token via the demo factory
if (!out.token) {
  const r = await send(op, new Contract(DEMO.factory).call("deploy_vanilla_token",
    new Address(DEMO.xlmSac).toScVal(), new Address(DEMO.verifier).toScVal(), new Address(out.auditor).toScVal(), xdr.ScVal.scvU32(Math.floor(Math.random() * 2 ** 31))));
  out.token = Address.fromScVal(r.ret).toString();
  save();
  console.log("cXLM token", out.token, r.hash);
}

// 4. Safe wasm
if (!out.safeWasmHash) {
  const wasm = readFileSync("contracts/wasm/coffer_safe.wasm");
  const r = await send(op, Operation.uploadContractWasm({ wasm }));
  out.safeWasmHash = hash(wasm).toString("hex");
  save();
  console.log("safe wasm uploaded", out.safeWasmHash, r.hash);
}
Object.assign(out, { verifier: DEMO.verifier, factory: DEMO.factory, xlmSac: DEMO.xlmSac, network: "testnet" });
save();
console.log("done; wrote", OUT);
