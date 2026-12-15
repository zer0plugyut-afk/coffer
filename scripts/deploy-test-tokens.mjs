/**
 * Adds the four test tokens next to cXLM: deploys Coffer's mintable SEP-41 test tokens (USDC, EURC, WBTC, USDT), then
 * their confidential wrappers (cUSDC, cEURC, cWBTC, cUSDT) through the OpenZeppelin demo factory, wired to Coffer's
 * auditor registry and the shared verifier. Idempotent: rerunning skips anything already deployed.
 * Public addresses and tx hashes go to src/lib/deployment.json. Secrets stay in /workspace/coffer-secrets (never printed).
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { Address, BASE_FEE, Contract, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";

const OUT = "src/lib/deployment.json";
const SECRETS_FILE = "/workspace/coffer-secrets/testnet.json";
const server = new rpc.Server("https://soroban-testnet.stellar.org");
const secrets = JSON.parse(readFileSync(SECRETS_FILE, "utf8"));
const out = JSON.parse(readFileSync(OUT, "utf8"));
const save = () => writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
const op = Keypair.fromSecret(secrets.operatorSecret);

async function send(operation) {
  const src = await server.getAccount(op.publicKey());
  const tx = new TransactionBuilder(src, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(operation).setTimeout(120).build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(op);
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

const TOKENS = [
  { code: "USDC", name: "Test USDC" },
  { code: "EURC", name: "Test EURC" },
  { code: "WBTC", name: "Test WBTC" },
  { code: "USDT", name: "Test USDT" },
];

out.testTokens ??= {};
out.txs ??= {};

if (!out.testTokenWasmHash) {
  const wasm = readFileSync("contracts/wasm/coffer_test_token.wasm");
  const r = await send(Operation.uploadContractWasm({ wasm }));
  out.testTokenWasmHash = (await import("node:crypto")).createHash("sha256").update(wasm).digest("hex");
  out.txs.testTokenWasmUpload = r.hash;
  save();
  console.log("test token wasm uploaded", out.testTokenWasmHash, r.hash);
}

for (const t of TOKENS) {
  const rec = (out.testTokens[t.code] ??= {});
  if (!rec.underlying) {
    const salt = (await import("node:crypto")).randomBytes(32);
    const r = await send(Operation.createCustomContract({
      address: new Address(op.publicKey()),
      wasmHash: Buffer.from(out.testTokenWasmHash, "hex"),
      salt,
      constructorArgs: [
        new Address(op.publicKey()).toScVal(),
        nativeToScVal(t.name, { type: "string" }),
        nativeToScVal(t.code, { type: "string" }),
        nativeToScVal(7, { type: "u32" }),
      ],
    }));
    rec.underlying = Address.fromScVal(r.ret).toString();
    rec.deployTx = r.hash;
    save();
    console.log(t.code, "test token", rec.underlying, r.hash);
  }
  if (!rec.confidential) {
    const r = await send(new Contract(out.factory).call("deploy_vanilla_token",
      new Address(rec.underlying).toScVal(), new Address(out.verifier).toScVal(), new Address(out.auditor).toScVal(), xdr.ScVal.scvU32(Math.floor(Math.random() * 2 ** 31))));
    rec.confidential = Address.fromScVal(r.ret).toString();
    rec.confidentialTx = r.hash;
    save();
    console.log("c" + t.code, "confidential token", rec.confidential, r.hash);
  }
}
console.log("done");
