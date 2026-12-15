import "server-only";
import { Address, Contract, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr, Account, BASE_FEE } from "@stellar/stellar-sdk";
import { CONTRACTS, NETWORK } from "@/lib/config";
import { HORIZON_URL, RPC_URL } from "./env";

export const server = new rpc.Server(RPC_URL);

/** Raw JSON-RPC call to the Stellar RPC (used by the proxy route). */
export async function rpcCall(body: unknown): Promise<Response> {
  return fetch(RPC_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
}

const NULL_ACCOUNT = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

/** Read-only contract call via simulation. */
export async function readContract(contractId: string, method: string, args: xdr.ScVal[] = []): Promise<xdr.ScVal | null> {
  const tx = new TransactionBuilder(new Account(NULL_ACCOUNT, "0"), { fee: BASE_FEE, networkPassphrase: NETWORK.passphrase })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(30)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) return null;
  return sim.result?.retval ?? null;
}

/** Is a contract instance live on chain? */
export async function contractLive(id: string): Promise<boolean> {
  try {
    const key = xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({ contract: new Address(id).toScAddress(), key: xdr.ScVal.scvLedgerKeyContractInstance(), durability: xdr.ContractDataDurability.persistent() }),
    );
    const r = await server.getLedgerEntries(key);
    return r.entries.length > 0;
  } catch {
    return false;
  }
}

/** SAC (or any SEP-41) balance of an address, in base units. */
export async function sacBalance(token: string, holder: string): Promise<bigint | null> {
  const v = await readContract(token, "balance", [nativeToScVal(Address.fromString(holder), { type: "address" })]);
  return v ? BigInt(scValToNative(v) as bigint) : null;
}

/** Confidential registration for an account: null when not registered. */
export async function confidentialAccount(token: string, holder: string): Promise<{ auditorId: number } | null> {
  const v = await readContract(token, "confidential_balance", [nativeToScVal(Address.fromString(holder), { type: "address" })]);
  if (!v) return null;
  const n = scValToNative(v) as Record<string, unknown>;
  return { auditorId: Number(n.auditor_id ?? 0) };
}

/** Horizon account: native + other balances, or null when the account isn't funded yet. */
export async function horizonAccount(address: string) {
  const r = await fetch(`${HORIZON_URL}/accounts/${address}`, { cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Horizon ${r.status}`);
  const j = (await r.json()) as { sequence: string; balances: { balance: string; asset_type: string; asset_code?: string; asset_issuer?: string }[] };
  return {
    sequence: j.sequence,
    balances: j.balances.map((b) => ({
      code: b.asset_type === "native" ? "XLM" : (b.asset_code ?? "?"),
      issuer: b.asset_issuer ?? null,
      // Horizon gives 7-dp decimal strings; convert to stroops.
      amount: toStroops(b.balance).toString(),
    })),
  };
}

export function toStroops(s: string): bigint {
  const [w, f = ""] = s.split(".");
  return BigInt(w) * 10_000_000n + BigInt((f + "0000000").slice(0, 7));
}

export { CONTRACTS };
