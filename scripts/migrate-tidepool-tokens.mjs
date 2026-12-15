/**
 * Moves cUSDC and cUSDT onto Tidepool's Stellar Testnet assets (USDC / USDT issued by Tidepool's issuer), so they match
 * the Tidepool USDC / USDT on Ethereum Sepolia that the bridge uses. Idempotent.
 *  - deploys the Stellar Asset Contract for a Tidepool asset if it is missing
 *  - deploys the confidential wrapper through Coffer's factory (cUSDC reuses the Earn wrapper)
 *  - gives Coffer's operator a trustline and a faucet float of each asset
 * Public ids go to src/lib/deployment.json (testTokens.USDC / testTokens.USDT). Secrets are never printed.
 */
import fs from "node:fs";
import { Address, Asset, BASE_FEE, Contract, Horizon, Keypair, Networks, Operation, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";

const OUT = "src/lib/deployment.json";
const PASS = Networks.TESTNET;
const server = new rpc.Server("https://soroban-testnet.stellar.org"), hz = new Horizon.Server("https://horizon-testnet.stellar.org");
const dep = JSON.parse(fs.readFileSync(OUT, "utf8"));
const save = () => fs.writeFileSync(OUT, JSON.stringify(dep, null, 2) + "\n");
const op = Keypair.fromSecret(JSON.parse(fs.readFileSync("/workspace/coffer-secrets/testnet.json", "utf8")).operatorSecret);
const ISSUER = "GDXABUSRHP4YA5CELHLNJQ4M3TX2BSJ6PEMDFCG2RA4PQLAQLRMFFQAN";
const FLOAT = 10_000_000;
async function waitTx(h) { for (let i = 0; i < 40; i++) { await new Promise((r) => setTimeout(r, 1500)); const g = await server.getTransaction(h); if (g.status === "SUCCESS") return g; if (g.status === "FAILED") throw new Error("failed " + h); } throw new Error("timeout " + h); }
async function soroban(o) {
  const a = await server.getAccount(op.publicKey());
  let tx = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(o).setTimeout(120).build();
  tx = await server.prepareTransaction(tx); tx.sign(op);
  const s = await server.sendTransaction(tx); if (s.status === "ERROR") throw new Error("rejected");
  const g = await waitTx(s.hash); return { hash: s.hash, ret: g.returnValue };
}
async function classic(kp, ops) {
  const a = await hz.loadAccount(kp.publicKey());
  const b = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }); ops.forEach((o) => b.addOperation(o));
  const tx = b.setTimeout(60).build(); tx.sign(kp); return (await hz.submitTransaction(tx)).hash;
}
async function live(id) {
  const key = xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({ contract: new Address(id).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent() }));
  return (await server.getLedgerEntries(key)).entries.length > 0;
}
const issuer = Keypair.fromSecret(fs.readFileSync("/workspace/tidepool/.secrets/stellar-issuer.key", "utf8").trim());
for (const code of ["USDC", "USDT"]) {
  const asset = new Asset(code, ISSUER);
  const sac = asset.contractId(PASS);
  const prev = dep.testTokens[code];
  const rec = prev.issuer === ISSUER ? prev : { legacy: { underlying: prev.underlying, confidential: prev.confidential } };
  rec.code = code; rec.issuer = ISSUER; rec.underlying = sac;
  if (!(await live(sac))) { rec.sacTx = (await soroban(Operation.createStellarAssetContract({ asset }))).hash; console.log(code, "SAC deployed", rec.sacTx); }
  if (!rec.confidential || rec.confidential === rec.legacy?.confidential) {
    if (code === "USDC" && dep.earn?.cUsdc) { rec.confidential = dep.earn.cUsdc; rec.confidentialTx = "a130c1bda2659631121b91543a105dc34d83d91e67adc1f4697aeff5c4529403"; }
    else {
      const r = await soroban(new Contract(dep.factory).call("deploy_vanilla_token", new Address(sac).toScVal(), new Address(dep.verifier).toScVal(), new Address(dep.auditor).toScVal(), xdr.ScVal.scvU32(Math.floor(Math.random() * 2 ** 31))));
      rec.confidential = Address.fromScVal(r.ret).toString(); rec.confidentialTx = r.hash;
    }
    console.log("c" + code, rec.confidential);
  }
  delete rec.deployTx;
  dep.testTokens[code] = rec; save();
  const acct = await hz.loadAccount(op.publicKey());
  const line = acct.balances.find((b) => b.asset_code === code && b.asset_issuer === ISSUER);
  if (!line) console.log(code, "operator trustline", await classic(op, [Operation.changeTrust({ asset })]));
  const bal = Number(line?.balance ?? 0);
  if (bal < FLOAT / 2) console.log(code, "operator float", await classic(issuer, [Operation.payment({ destination: op.publicKey(), asset, amount: String(FLOAT - Math.floor(bal)) })]));
}
console.log(JSON.stringify({ USDC: dep.testTokens.USDC, USDT: dep.testTokens.USDT }, null, 1));
