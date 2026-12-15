"use client";

/**
 * Read-only viewing links. A link carries the account's per-token viewing keys (vk) in its #fragment, which browsers
 * never send to a server. vk opens balances and transfer amounts, but proofs that spend need the spending key (sk),
 * so a viewing link can never move funds.
 */
import { H, addressToField, pointToBytes, fetchEvents, fromHex, isDisclosableEvent, scalarMul, toHex32, type KeyPair } from "stellar-confidential-token-sdk";
import { DEFAULT_TOKENS, DEPLOYED_LEDGER } from "@/lib/config";
import { PrivateAccount, chainClient, type PrivateView } from "./engine";
import type { SafeSession } from "./safe";
import type { CofferWallet } from "./engine";

export type ViewingKeys = { v: 1; kind: "wallet" | "safe"; keys: Record<string, string> };

const b64u = {
  enc(s: string) {
    return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  },
  dec(s: string) {
    const t = s.replace(/-/g, "+").replace(/_/g, "/");
    return decodeURIComponent(escape(atob(t + "===".slice((t.length + 3) % 4))));
  },
};

/** Collect viewing keys from unlocked personal wallets (unlocking any token not open yet). */
export async function walletViewingKeys(wallets: Record<string, CofferWallet>, unlockToken: (t: string) => Promise<CofferWallet | null>): Promise<ViewingKeys> {
  const keys: Record<string, string> = {};
  for (const t of DEFAULT_TOKENS) {
    const w = wallets[t.contract] ?? (await unlockToken(t.contract));
    if (w) keys[t.contract] = toHex32(w.account.keys.vk);
  }
  if (!Object.keys(keys).length) throw new Error("Your private balances aren't unlocked yet.");
  return { v: 1, kind: "wallet", keys };
}

/** Collect a Safe's viewing keys from its unlocked session. */
export function safeViewingKeys(session: SafeSession): ViewingKeys {
  const keys: Record<string, string> = {};
  for (const t of DEFAULT_TOKENS) keys[t.contract] = toHex32(session.accountFor(t.contract).keys.vk);
  return { v: 1, kind: "safe", keys };
}

export function viewingLink(address: string, payload: ViewingKeys): string {
  return `${window.location.origin}/view/${address}#v=${b64u.enc(JSON.stringify(payload))}`;
}

export function parseViewingHash(hash: string): ViewingKeys | null {
  const p = new URLSearchParams(hash.replace(/^#/, "")).get("v");
  if (!p) return null;
  try {
    const j = JSON.parse(b64u.dec(p)) as ViewingKeys;
    if (!j || typeof j.keys !== "object" || !j.keys) return null;
    const keys: Record<string, string> = {};
    for (const [k, v] of Object.entries(j.keys)) if (typeof v === "string" && /^(0x)?[0-9a-fA-F]{1,64}$/.test(v)) keys[k] = v;
    return Object.keys(keys).length ? { v: 1, kind: j.kind === "safe" ? "safe" : "wallet", keys } : null;
  } catch {
    return null;
  }
}

/** Open a read-only private account from a viewing key (no spending key). */
function openViewer(address: string, token: string, vkHex: string): PrivateAccount {
  const vk = fromHex(vkHex.replace(/^0x/, ""));
  const keys: KeyPair = { sk: 0n, vk, Y: H, PVK: scalarMul(vk, H), addrF: addressToField(token) };
  return PrivateAccount.open(address, keys, token);
}

export type ViewerBalance = { token: string; registered: boolean; spendable: bigint | null; pending: bigint | null; error?: string };
export type ViewerRow = {
  id: string; txHash: string; ledger: number; token: string; type: string;
  from: string | null; to: string | null; amount: bigint | null;
};

/** Decrypt live balances and history for one account with its viewing keys. */
export async function loadViewing(address: string, payload: ViewingKeys): Promise<{ balances: ViewerBalance[]; rows: ViewerRow[] }> {
  const balances: ViewerBalance[] = [];
  const rows: ViewerRow[] = [];
  await Promise.all(
    DEFAULT_TOKENS.map(async (t) => {
      const vkHex = payload.keys[t.contract];
      const client = chainClient(t.contract);
      const onchain = await client.confidentialBalance(address).catch(() => null);
      if (!vkHex) {
        balances.push({ token: t.contract, registered: !!onchain, spendable: null, pending: null });
        return;
      }
      const acct = openViewer(address, t.contract, vkHex);
      // Check the key matches the account's on-chain viewing key, so a wrong link says so.
      if (onchain) {
        const hex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");
        if (hex(pointToBytes(scalarMul(fromHex(vkHex.replace(/^0x/, "")), H))) !== hex(pointToBytes(onchain.viewingPublicKey))) {
          balances.push({ token: t.contract, registered: true, spendable: null, pending: null, error: "Key doesn't match" });
          return;
        }
      }
      if (!onchain) {
        balances.push({ token: t.contract, registered: false, spendable: null, pending: null });
      } else {
        const v: PrivateView = await acct.view();
        balances.push({ token: t.contract, registered: v.registered, spendable: v.spendable, pending: v.pending });
      }
      const { events } = await fetchEvents(client, { startLedger: DEPLOYED_LEDGER }).catch(() => ({ events: [] }));
      for (const e of events) {
        const from = "from" in e ? (e.from as string) : null;
        const to = "to" in e ? (e.to as string) : null;
        const who = "account" in e ? (e.account as string) : null;
        if (from !== address && to !== address && who !== address) continue;
        // Register events are kept (hidden in the list) so merge amounts can be rebuilt from the account's setup.
        if (e.type === "register" && who !== address) continue;
        let amount: bigint | null = null;
        if (isDisclosableEvent(e)) amount = await acct.transferAmount(e).catch(() => null);
        else if ((e.type === "deposit" || e.type === "withdraw") && "amount" in e) amount = BigInt(e.amount as bigint);
        rows.push({ id: `${t.contract}:${(e as { cursor?: string }).cursor ?? `${e.txHash}:${e.type}`}`, txHash: e.txHash, ledger: e.ledger, token: t.contract, type: e.type, from: from ?? who, to, amount });
      }
    }),
  );
  const order = new Map(DEFAULT_TOKENS.map((t, i) => [t.contract, i]));
  balances.sort((a, b) => order.get(a.token)! - order.get(b.token)!);
  rows.sort((a, b) => b.ledger - a.ledger);
  return { balances, rows };
}
