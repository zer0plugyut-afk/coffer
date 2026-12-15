import "server-only";
import { Address, BASE_FEE, Contract, Keypair, StrKey, TransactionBuilder, hash, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { sep53Payload } from "stellar-confidential-token-sdk";
import { CONTRACTS, NETWORK, SAFE_WASM_HASH, isCofferToken, isUnderlying } from "@/lib/config";
import { readContract, server } from "./chain";
import { db, getMeta, setMeta } from "./db";

export type SafeRow = {
  address: string; name: string; threshold: number; owners: string; creator: string; auditor_id: number; auditor_key: string;
  auditor_tx: string | null; vault: string; created_tx: string | null; created_at: number;
};
export type ProposalRow = {
  id: string; safe: string; kind: string; to_addr: string | null; sealed: string | null; call: string; proposer: string; signatures: string;
  rejections: string; status: string; exec_hash: string | null; executed_by: string | null; expires_at_ledger: number; created_at: number; updated_at: number; token?: string | null;
};

export const safeJson = (r: SafeRow, withVault = false) => ({
  address: r.address, name: r.name, threshold: r.threshold, owners: JSON.parse(r.owners) as string[], creator: r.creator,
  auditorId: r.auditor_id, auditorKey: r.auditor_key, auditorTx: r.auditor_tx, createdTx: r.created_tx, createdAt: new Date(r.created_at).toISOString(),
  ...(withVault ? { vault: r.vault } : {}),
});
export const proposalJson = (r: ProposalRow) => ({
  id: r.id, safe: r.safe, kind: r.kind, to: r.to_addr, token: r.token ?? CONTRACTS.token, sealed: r.sealed, call: JSON.parse(r.call) as Record<string, unknown>, proposer: r.proposer,
  signatures: JSON.parse(r.signatures) as Record<string, string>, rejections: JSON.parse(r.rejections) as Record<string, string>, status: r.status,
  execHash: r.exec_hash, executedBy: r.executed_by, expiresAtLedger: r.expires_at_ledger,
  createdAt: new Date(r.created_at).toISOString(), updatedAt: new Date(r.updated_at).toISOString(),
});

export function getSafe(address: string): SafeRow | undefined {
  return db().prepare("SELECT * FROM safe_accounts WHERE address = ?").get(address) as SafeRow | undefined;
}

/** Wasm hash behind a contract instance (hex), or null when the contract doesn't exist. */
export async function wasmHashOf(contractId: string): Promise<string | null> {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({ contract: new Address(contractId).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent() }),
  );
  const r = await server.getLedgerEntries(key);
  const e = r.entries[0];
  if (!e) return null;
  const exe = e.val.contractData().val().instance().executable();
  return exe.switch().name === "contractExecutableWasm" ? exe.wasmHash().toString("hex") : null;
}

/** Name, owners and threshold read from a Coffer Safe on chain. Null when the address isn't a Coffer Safe. */
export async function readSafeConfig(address: string): Promise<{ name: string; owners: string[]; threshold: number } | null> {
  if ((await wasmHashOf(address)) !== SAFE_WASM_HASH) return null;
  const [n, o, t] = await Promise.all([readContract(address, "name"), readContract(address, "owners"), readContract(address, "threshold")]);
  if (!o || !t) return null;
  const owners = (o.vec() ?? []).map((v) => StrKey.encodeEd25519PublicKey(v.bytes()));
  return { name: n ? String(scValToNative(n)) : "", owners, threshold: Number(scValToNative(t)) };
}

function operator(): Keypair {
  const s = process.env.COFFER_OPERATOR_SECRET;
  if (!s) throw new Error("Coffer's auditor registry isn't configured on this server");
  return Keypair.fromSecret(s);
}

async function sendAsOperator(contract: string, method: string, args: xdr.ScVal[]): Promise<string> {
  const op = operator();
  const acct = await server.getAccount(op.publicKey());
  const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase }).addOperation(new Contract(contract).call(method, ...args)).setTimeout(120).build();
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(op);
  const s = await server.sendTransaction(prepared);
  if (s.status === "ERROR") throw new Error("The auditor registry rejected the update");
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const r = await server.getTransaction(s.hash);
    if (r.status === "SUCCESS") return s.hash;
    if (r.status === "FAILED") throw new Error("The auditor registry update failed");
  }
  throw new Error("The auditor registry update timed out");
}

async function auditorIdTaken(id: number): Promise<boolean> {
  return (await readContract(CONTRACTS.auditor, "get_key", [xdr.ScVal.scvU32(id)])) !== null;
}

const g = globalThis as unknown as { __cofferAuditorLock?: Promise<unknown> };

/** Give a Safe its own auditor id: the next free id in Coffer's registry, bound to the Safe's auditor public key. */
export async function registerSafeAuditor(pointHex: string): Promise<{ id: number; hash: string }> {
  const run = async () => {
    const fromDb = (db().prepare("SELECT MAX(auditor_id) AS m FROM safe_accounts").get() as { m: number | null }).m ?? 0;
    let id = Math.max(fromDb, Number(getMeta("auditor:last") ?? 0)) + 1;
    while (await auditorIdTaken(id)) id++;
    for (let attempt = 0; ; attempt++) {
      try {
        const h = await sendAsOperator(CONTRACTS.auditor, "register_key", [xdr.ScVal.scvU32(id), xdr.ScVal.scvBytes(Buffer.from(pointHex, "hex")), new Address(operator().publicKey()).toScVal()]);
        setMeta("auditor:last", String(id));
        return { id, hash: h };
      } catch (e) {
        const taken = String((e as Error)?.message ?? e).includes("3300") || (await auditorIdTaken(id).catch(() => false));
        if (!taken || attempt >= 10) throw e;
        do { id++; } while (await auditorIdTaken(id));
      }
    }
  };
  const next = (g.__cofferAuditorLock ?? Promise.resolve()).catch(() => {}).then(run);
  g.__cofferAuditorLock = next;
  return next;
}

/** Owners and threshold that an `update_owners` call would set. */
export function ownersCallArgs(call: { func: string }): { owners: string[]; threshold: number } | null {
  try {
    const inv = xdr.HostFunction.fromXDR(call.func, "base64").invokeContract();
    if (inv.functionName().toString() !== "update_owners") return null;
    const [o, t] = inv.args();
    if (!o || !t) return null;
    return { owners: (o.vec() ?? []).map((v) => StrKey.encodeEd25519PublicKey(v.bytes())), threshold: t.u32() };
  } catch {
    return null;
  }
}

function checkOwnersArgs(args: xdr.ScVal[]): string | null {
  const [o, t] = args;
  if (args.length !== 2 || !o || !t) return "Malformed co-signer change.";
  const owners = (o.vec() ?? []).map((v) => { try { return v.bytes().length === 32 ? StrKey.encodeEd25519PublicKey(v.bytes()) : ""; } catch { return ""; } });
  const threshold = t.u32();
  if (owners.length === 0 || owners.some((x) => !x)) return "Add at least one co-signer.";
  if (owners.length > 10) return "A Safe can have at most 10 co-signers.";
  if (new Set(owners).size !== owners.length) return "A co-signer is listed twice.";
  if (threshold < 1 || threshold > owners.length) return "Approvals needed must be between 1 and the number of co-signers.";
  return null;
}

/** After a co-signer change lands, record the Safe's live owners and threshold. */
export async function syncSafeConfig(address: string): Promise<void> {
  const chain = await readSafeConfig(address);
  if (!chain) return;
  db().prepare("UPDATE safe_accounts SET owners = ?, threshold = ? WHERE address = ?").run(JSON.stringify(chain.owners), chain.threshold, address);
}

/** Recompute the signing payload from the stored auth entry: proves the payload belongs to this Safe and this call. */
export function checkPreparedCall(safe: string, call: { func: string; auth: string; preimage: string; payload: string; expiresAtLedger: number }): string | null {
  try {
    const entry = xdr.SorobanAuthorizationEntry.fromXDR(call.auth, "base64");
    const cred = entry.credentials().address();
    if (Address.fromScAddress(cred.address()).toString() !== safe) return "This call isn't for this Safe.";
    if (cred.signatureExpirationLedger() !== call.expiresAtLedger) return "Expiry mismatch.";
    const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
      new xdr.HashIdPreimageSorobanAuthorization({ networkId: hash(Buffer.from(NETWORK.passphrase)), nonce: cred.nonce(), signatureExpirationLedger: call.expiresAtLedger, invocation: entry.rootInvocation() }),
    );
    if (preimage.toXDR("base64") !== call.preimage) return "Signing data mismatch.";
    if (hash(preimage.toXDR()).toString("hex") !== call.payload) return "Signing payload mismatch.";
    const fn = xdr.HostFunction.fromXDR(call.func, "base64");
    if (fn.switch().name !== "hostFunctionTypeInvokeContract") return "Unsupported call.";
    const inv = fn.invokeContract();
    const root = entry.rootInvocation().function();
    if (root.switch().name !== "sorobanAuthorizedFunctionTypeContractFn" || root.contractFn().toXDR("base64") !== inv.toXDR("base64")) return "The approval doesn't match the call.";
    const target = Address.fromScAddress(inv.contractAddress()).toString();
    const fnName = inv.functionName().toString();
    if (target === safe && fnName === "update_owners") return checkOwnersArgs(inv.args());
    if (!isCofferToken(target) && !isUnderlying(target)) return "Safes can only use Coffer tokens here.";
    return null;
  } catch {
    return "Malformed call.";
  }
}

export function verifyOwnerSig(owner: string, payloadHex: string, sigHex: string): boolean {
  try {
    return Keypair.fromPublicKey(owner).verify(Buffer.from(payloadHex, "hex"), Buffer.from(sigHex, "hex"));
  } catch {
    return false;
  }
}

/** Message an owner signs (SEP-53) to reject a proposal. */
export const rejectMessage = (id: string) => `Coffer: reject Safe proposal ${id}`;
export function verifyRejectSig(owner: string, id: string, sigHex: string): boolean {
  try {
    return Keypair.fromPublicKey(owner).verify(Buffer.from(sep53Payload(new TextEncoder().encode(rejectMessage(id)))), Buffer.from(sigHex, "hex"));
  } catch {
    return false;
  }
}

/** Did `hash` land successfully and carry this proposal's Safe authorization (same nonce)? */
export async function txExecutesProposal(txHash: string, authXdr: string): Promise<"ok" | "pending" | "failed" | "mismatch"> {
  const r = await server.getTransaction(txHash);
  if (r.status === rpc.Api.GetTransactionStatus.NOT_FOUND) return "pending";
  if (r.status === rpc.Api.GetTransactionStatus.FAILED) return "failed";
  const want = xdr.SorobanAuthorizationEntry.fromXDR(authXdr, "base64").credentials().address().nonce().toString();
  const env = r.envelopeXdr;
  const tx = env.switch().name === "envelopeTypeTx" ? env.v1().tx() : env.feeBump().tx().innerTx().v1().tx();
  for (const op of tx.operations()) {
    if (op.body().switch().name !== "invokeHostFunction") continue;
    for (const a of op.body().invokeHostFunctionOp().auth()) {
      if (a.credentials().switch().name === "sorobanCredentialsAddress" && a.credentials().address().nonce().toString() === want) return "ok";
    }
  }
  return "mismatch";
}
