"use client";

/** Auditor view: decrypt every cXLM transfer and withdrawal bound to one auditor id, with that auditor's key. */
import { H, auditTransferRecipientChannel, auditTransferSenderChannel, auditWithdraw, fetchEvents, fromHex, pointToBytes, scalarMul } from "stellar-confidential-token-sdk";
import { DEFAULT_TOKENS, DEPLOYED_LEDGER } from "@/lib/config";
import { chainClient } from "./engine";

export type AuditRow = {
  id: string; txHash: string; ledger: number; type: "transfer" | "withdraw" | "deposit"; token: string;
  from: string; to: string; amount: bigint; senderBalanceAfter: bigint | null; side: "sender" | "recipient" | "both";
};

const hex = (u: Uint8Array) => Array.from(u, (b) => b.toString(16).padStart(2, "0")).join("");

export async function auditorView(auditorId: number, keyHex: string): Promise<{ rows: AuditRow[]; accounts: number }> {
  const clean = keyHex.trim().replace(/^0x/, "");
  if (!/^[0-9a-fA-F]{1,64}$/.test(clean)) throw new Error("An auditor key is a 64-character hex value.");
  const k = fromHex(clean);
  const client = chainClient();
  const onChain = await client.auditorKey(auditorId).catch(() => null);
  if (!onChain) throw new Error(`There's no auditor ID ${auditorId} in Coffer's registry.`);
  if (hex(pointToBytes(scalarMul(k, H))) !== hex(pointToBytes(onChain))) throw new Error(`That key doesn't match auditor ID ${auditorId}.`);
  const rows: AuditRow[] = [];
  const users = new Set<string>();
  for (const t of DEFAULT_TOKENS) {
    const tc = chainClient(t.contract);
    const { events } = await fetchEvents(tc, { startLedger: DEPLOYED_LEDGER }).catch(() => ({ events: [] }));
    const auditorOf = new Map<string, number>();
    for (const e of events) if (e.type === "register") auditorOf.set(e.account, e.auditorId);
    for (const [a, v] of auditorOf) if (v === auditorId) users.add(a);
    const mine = (a: string) => auditorOf.get(a) === auditorId;
    const token = t.contract;
    for (const e of events) {
    if (e.type === "transfer") {
      const s = mine(e.from), r = mine(e.to);
      if (!s && !r) continue;
      const sc = s ? auditTransferSenderChannel(k, e) : null;
      const rc = r ? auditTransferRecipientChannel(k, e) : null;
      rows.push({ id: e.cursor, txHash: e.txHash, ledger: e.ledger, type: "transfer", token, from: e.from, to: e.to, amount: (sc?.amount ?? rc?.amount)!, senderBalanceAfter: sc?.senderBalance ?? null, side: s && r ? "both" : s ? "sender" : "recipient" });
    } else if (e.type === "withdraw" && mine(e.from)) {
      rows.push({ id: e.cursor, txHash: e.txHash, ledger: e.ledger, type: "withdraw", token, from: e.from, to: e.to, amount: e.amount, senderBalanceAfter: auditWithdraw(k, e).senderBalance, side: "sender" });
    } else if (e.type === "deposit" && mine(e.to)) {
      rows.push({ id: e.cursor, txHash: e.txHash, ledger: e.ledger, type: "deposit", token, from: e.from, to: e.to, amount: e.amount, senderBalanceAfter: null, side: "recipient" });
    }
  }
  }
  rows.sort((a, b) => b.ledger - a.ledger);
  return { rows, accounts: users.size };
}
