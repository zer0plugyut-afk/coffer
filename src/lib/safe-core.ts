/**
 * Coffer Safe mechanics shared by the browser and the Node E2E script (no local imports, so Node can run it with type
 * stripping). A Safe is an M-of-N smart account (contracts/coffer-safe). Any call that needs the Safe's authorization
 * is prepared once (simulated, auth entry recorded with an expiry), then each owner signs the same 32-byte payload,
 * and finally anyone submits it with at least `threshold` signatures attached.
 */
import { Buffer } from "buffer";
import { Address, BASE_FEE, Contract, Keypair, Operation, StrKey, TransactionBuilder, hash, nativeToScVal, rpc, xdr, type Transaction } from "@stellar/stellar-sdk";

/** About 24 hours of ledgers: how long a proposal's signatures stay valid. */
export const PROPOSAL_TTL_LEDGERS = 17_280;

export function ownerBytes(g: string): Buffer {
  return Buffer.from(StrKey.decodeEd25519PublicKey(g));
}

/** createCustomContract op that deploys a Safe from the uploaded wasm, with its constructor run atomically. */
export function deploySafeOp(creator: string, wasmHashHex: string, name: string, owners: string[], threshold: number, salt: Buffer) {
  return Operation.createCustomContract({
    address: new Address(creator),
    wasmHash: Buffer.from(wasmHashHex, "hex"),
    salt,
    constructorArgs: [
      nativeToScVal(name, { type: "string" }),
      xdr.ScVal.scvVec(owners.map((o) => xdr.ScVal.scvBytes(ownerBytes(o)))),
      xdr.ScVal.scvU32(threshold),
    ],
  });
}

/** The address a Safe gets when `creator` deploys it with `salt`. */
export function predictSafeAddress(creator: string, salt: Buffer, networkPassphrase: string): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(Buffer.from(networkPassphrase)),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({ address: new Address(creator).toScAddress(), salt }),
      ),
    }),
  );
  return StrKey.encodeContract(hash(preimage.toXDR()));
}

export type PreparedCall = {
  /** HostFunction XDR (base64). */
  func: string;
  /** The Safe's auth entry with its expiry set, unsigned (base64). */
  auth: string;
  /** HashIdPreimage the owners sign (base64); Varial Wallet's signAuthEntry takes this. */
  preimage: string;
  /** sha256(preimage), hex: the exact bytes the Safe's __check_auth verifies. */
  payload: string;
  expiresAtLedger: number;
};

/**
 * Simulate `contract.method(args)` with `source` paying, find the auth entry for `safe`, pin its expiry and return
 * what owners need to sign. Throws when the call doesn't simulate.
 */
export async function prepareSafeCall(
  server: rpc.Server, networkPassphrase: string, source: string, safe: string, contractId: string, method: string, args: xdr.ScVal[],
): Promise<PreparedCall> {
  const acct = await server.getAccount(source);
  const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase }).addOperation(new Contract(contractId).call(method, ...args)).setTimeout(300).build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  const entries = sim.result?.auth ?? [];
  const mine = entries.filter((e) => e.credentials().switch().name === "sorobanCredentialsAddress" && Address.fromScAddress(e.credentials().address().address()).toString() === safe);
  if (mine.length !== 1) throw new Error(`Expected one Safe authorization, found ${mine.length}`);
  const others = entries.filter((e) => !mine.includes(e));
  if (others.some((e) => e.credentials().switch().name !== "sorobanCredentialsSourceAccount")) throw new Error("This call needs approval from another account too.");
  const entry = mine[0]!;
  const expiresAtLedger = sim.latestLedger + PROPOSAL_TTL_LEDGERS;
  entry.credentials().address().signatureExpirationLedger(expiresAtLedger);
  const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: hash(Buffer.from(networkPassphrase)),
      nonce: entry.credentials().address().nonce(),
      signatureExpirationLedger: expiresAtLedger,
      invocation: entry.rootInvocation(),
    }),
  );
  const op = tx.operations[0] as Operation.InvokeHostFunction;
  return {
    func: op.func.toXDR("base64"),
    auth: entry.toXDR("base64"),
    preimage: preimage.toXDR("base64"),
    payload: hash(preimage.toXDR()).toString("hex"),
    expiresAtLedger,
  };
}

/** Owner signature with a raw key (test keys and the E2E script). */
export function signPayload(kp: Keypair, payloadHex: string): string {
  return kp.sign(Buffer.from(payloadHex, "hex")).toString("hex");
}

/** True when `signatureHex` is `owner`'s ed25519 signature over the payload. */
export function verifyOwnerSignature(owner: string, payloadHex: string, signatureHex: string): boolean {
  try {
    return Keypair.fromPublicKey(owner).verify(Buffer.from(payloadHex, "hex"), Buffer.from(signatureHex, "hex"));
  } catch {
    return false;
  }
}

/** Vec<Signature{public_key, signature}> sorted by public key, as the Safe's __check_auth requires. */
function signaturesScVal(sigs: { owner: string; signature: string }[]): xdr.ScVal {
  const sorted = sigs
    .map((s) => ({ pk: ownerBytes(s.owner), sig: Buffer.from(s.signature, "hex") }))
    .sort((a, b) => Buffer.compare(a.pk, b.pk));
  return xdr.ScVal.scvVec(
    sorted.map((s) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("public_key"), val: xdr.ScVal.scvBytes(s.pk) }),
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol("signature"), val: xdr.ScVal.scvBytes(s.sig) }),
      ]),
    ),
  );
}

/** Build the final transaction (executor pays), with the owners' signatures on the Safe's auth entry. Unsigned by the executor. */
export async function buildSafeExecution(
  server: rpc.Server, networkPassphrase: string, executor: string, call: Pick<PreparedCall, "func" | "auth">, sigs: { owner: string; signature: string }[],
): Promise<Transaction> {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(call.auth, "base64");
  entry.credentials().address().signature(signaturesScVal(sigs));
  const acct = await server.getAccount(executor);
  const tx = new TransactionBuilder(acct, { fee: BASE_FEE, networkPassphrase })
    .addOperation(Operation.invokeHostFunction({ func: xdr.HostFunction.fromXDR(call.func, "base64"), auth: [entry] }))
    .setTimeout(180)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  return rpc.assembleTransaction(tx, sim).build();
}

/** Plain SAC transfer args: transfer(from, to, amount). */
export function sacTransferArgs(from: string, to: string, amount: bigint): xdr.ScVal[] {
  return [new Address(from).toScVal(), new Address(to).toScVal(), nativeToScVal(amount, { type: "i128" })];
}
