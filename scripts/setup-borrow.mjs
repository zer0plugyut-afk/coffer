/**
 * One-time idempotent setup for Coffer Borrow on Stellar Testnet:
 *  - Adds official Circle Testnet USDC trustline to the batcher & operator
 *  - Deploys a confidential token wrapper over Circle Testnet USDC SAC (CBIELTK6...)
 *  - Registers the batcher on the new confidential Circle USDC token (and verifies cXLM)
 *  - Writes public Borrow contract addresses into src/lib/deployment.json under "borrow"
 */
import fs from "node:fs";
import { Address, Asset, BASE_FEE, Contract, Horizon, Keypair, Networks, Operation, TransactionBuilder, rpc, xdr } from "@stellar/stellar-sdk";
import { ChainClient, CircuitProver, addressToField, buildRegisterWitness, deriveKeys, deriveSk, keypairSigner, sep53Payload, skSigningMessage, submitRegister } from "stellar-confidential-token-sdk";
import { loadCircuit } from "stellar-confidential-token-sdk/proving/artifacts";

const OUT = "src/lib/deployment.json";
const SEC = "/workspace/coffer-secrets/";
const PASS = Networks.TESTNET;
const RPC = "https://soroban-testnet.stellar.org";
const server = new rpc.Server(RPC);
const hz = new Horizon.Server("https://horizon-testnet.stellar.org");

const dep = JSON.parse(fs.readFileSync(OUT, "utf8"));
const save = () => fs.writeFileSync(OUT, JSON.stringify(dep, null, 2) + "\n");

const op = Keypair.fromSecret(JSON.parse(fs.readFileSync(SEC + "testnet.json", "utf8")).operatorSecret);
const earnSec = JSON.parse(fs.readFileSync(SEC + "earn.json", "utf8"));
const batcher = Keypair.fromSecret(earnSec.batcherSecret);

const CIRCLE_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const CIRCLE_USDC_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
const CIRCLE_USDC = new Asset("USDC", CIRCLE_ISSUER);

const B = (dep.borrow ??= {});
Object.assign(B, {
  batcher: batcher.publicKey(),
  circleUsdcIssuer: CIRCLE_ISSUER,
  circleUsdcSac: CIRCLE_USDC_SAC,
  xlmSac: dep.xlmSac,
  cXlm: dep.token,
  venues: {
    blend: {
      name: "Blend",
      subtitle: "Testnet v2.1 Lending Pool",
      pool: "CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q",
      oracle: "CAZOKR2Y5E2OSWSIBRVZMJ47RUTQPIGVWSAQ2UISGAVC46XKPGDG5PKI",
      url: "https://www.blend.capital",
      llamaSlug: "blend-pools-v2",
      logo: "/brand/blend.webp",
      backstop: "CBGSFY6NR5TSCQJH5EGVMCFTHLZBCAO7YPIW426WSD46V3TESPA3U6DI",
    },
    xoxno: {
      name: "XOXNO Lending",
      subtitle: "Testnet Spoke 2 (XLM & USDC)",
      controller: "CCXRWJ6SIU2WPFEGLFGJVITPL57QAYIMIO6OAM2NBGNDQSSCK2FFV3F3",
      pool: "CBSGF6QOQAMPFBEVSYPEQHSZRIHJ6RCGUPCRDMUX36DEKRWFAO2PZB5A",
      oracle: "CBMARXSYE56NPDLX42TTICM5GS5XQCYRD5VMCJME624TS6C2S53VETYU",
      hubId: 1,
      spokeId: 2,
      url: "https://xoxno.com",
      llamaSlug: "xoxno-lending",
      logo: "/brand/xoxno.svg",
    },
  },
});

async function waitTx(h) {
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const g = await server.getTransaction(h);
    if (g.status === "SUCCESS") return g;
    if (g.status === "FAILED") throw new Error("failed " + h);
  }
  throw new Error("timeout " + h);
}

async function soroban(kp, operation) {
  const a = await server.getAccount(kp.publicKey());
  let tx = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS }).addOperation(operation).setTimeout(120).build();
  tx = await server.prepareTransaction(tx);
  tx.sign(kp);
  const s = await server.sendTransaction(tx);
  if (s.status === "ERROR") throw new Error("rejected: " + JSON.stringify(s.errorResult));
  const g = await waitTx(s.hash);
  return { hash: s.hash, ret: g.returnValue };
}

async function classic(kp, ops) {
  const a = await hz.loadAccount(kp.publicKey());
  const b = new TransactionBuilder(a, { fee: BASE_FEE, networkPassphrase: PASS });
  ops.forEach((o) => b.addOperation(o));
  const tx = b.setTimeout(60).build();
  tx.sign(kp);
  return (await hz.submitTransaction(tx)).hash;
}

const hasTrust = async (g) => (await hz.loadAccount(g)).balances.some((b) => b.asset_code === "USDC" && b.asset_issuer === CIRCLE_ISSUER);

// 1. Add Circle Testnet USDC trustline to batcher & operator
for (const kp of [batcher, op]) {
  if (!(await hasTrust(kp.publicKey()))) {
    const h = await classic(kp, [Operation.changeTrust({ asset: CIRCLE_USDC })]);
    console.log("circle USDC trustline added for", kp.publicKey(), h);
  } else {
    console.log("circle USDC trustline already exists for", kp.publicKey());
  }
}

// 2. Deploy confidential wrapper over Circle Testnet USDC SAC
if (!B.cCircleUsdc) {
  const r = await soroban(
    batcher,
    new Contract(dep.factory).call(
      "deploy_vanilla_token",
      new Address(CIRCLE_USDC_SAC).toScVal(),
      new Address(dep.verifier).toScVal(),
      new Address(dep.auditor).toScVal(),
      xdr.ScVal.scvU32(Math.floor(Math.random() * 2 ** 31)),
    ),
  );
  B.cCircleUsdc = Address.fromScVal(r.ret).toString();
  B.cCircleUsdcTx = r.hash;
  save();
  console.log("deployed cCircleUsdc:", B.cCircleUsdc, "tx:", r.hash);
} else {
  console.log("cCircleUsdc already deployed:", B.cCircleUsdc);
}

// 3. Register batcher on cCircleUsdc and cXlm
const prover = new CircuitProver(loadCircuit("register"));
for (const t of [B.cCircleUsdc, dep.token]) {
  const c = new ChainClient({ rpcUrl: RPC, networkPassphrase: PASS, contracts: { token: t, verifier: dep.verifier, auditor: dep.auditor } });
  const existing = await c.confidentialBalance(batcher.publicKey());
  if (existing) {
    console.log("batcher already registered on", t);
    continue;
  }
  const root = batcher.sign(Buffer.from(sep53Payload(skSigningMessage(t, batcher.publicKey()))));
  const keys = deriveKeys(deriveSk(new Uint8Array(root), t, batcher.publicKey()).sk, addressToField(t));
  const w = buildRegisterWitness(keys, batcher.publicKey());
  const { proof } = await prover.prove(w.inputs);
  const reg = await submitRegister(c, keypairSigner(earnSec.batcherSecret, PASS), batcher.publicKey(), 0, w, proof);
  console.log("batcher registered on", t, "tx:", reg.hash);
}
await prover.destroy();

save();
console.log("DONE:", JSON.stringify({ cCircleUsdc: B.cCircleUsdc, cCircleUsdcTx: B.cCircleUsdcTx, batcher: B.batcher }));
