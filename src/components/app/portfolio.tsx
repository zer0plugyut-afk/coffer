"use client";

import type { ReactNode } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useQuery } from "@tanstack/react-query";
import { BORROW_USDC_TOKENS, isBorrowUsdc, DEFAULT_TOKENS, tokenByContract, type TokenInfo } from "@/lib/config";
import { useAccountInfo, useSession } from "@/lib/client/session";
import { Icon, type IconName } from "../kite/icons";
import { Card } from "../kite/ui";
import { RollingNumber } from "../motion";
import type { Workspace } from "./shell";

export type PriceEntry = { usd: number; change24h: number | null; sparkline: number[] };
export type PriceBook = { prices: Record<string, PriceEntry>; updatedAt: string; stale: boolean };

/** Prices come from Coffer's own /api/prices (server-side cached); the browser never calls the price provider. */
export function usePrices() {
  return useQuery({ queryKey: ["prices"], queryFn: async () => { const r = await fetch("/api/prices", { cache: "no-store" }); if (!r.ok) throw new Error("Prices unavailable"); return (await r.json()) as PriceBook; }, refetchInterval: 60_000, staleTime: 30_000 });
}

export function fmtUsd(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const digits = abs > 0 && abs < 0.01 ? 4 : abs < 1 ? 3 : 2;
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: digits });
}

const tokens = (units: bigint) => Number(units) / 1e7;

/** Tiny 7-day line, inline SVG. */
export function Sparkline({ data, up, width = 64, height = 24 }: { data: number[]; up: boolean; width?: number; height?: number }) {
  if (data.length < 2) return <span className="inline-block" style={{ width, height }} aria-hidden />;
  const min = Math.min(...data), max = Math.max(...data), span = max - min || 1;
  const pts = data.map((v, i) => `${((i / (data.length - 1)) * (width - 2) + 1).toFixed(1)},${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(1)}`).join(" ");
  const color = up ? "#0c9a53" : "#d14343";
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0" aria-hidden>
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" className={up ? "dark:stroke-[#3df29a]" : "dark:stroke-[#fb7185]"} />
    </svg>
  );
}

/** 24h change with an up/down arrow: green up, red down. */
export function ChangePill({ change }: { change: number | null | undefined }) {
  if (change === null || change === undefined) return <span className="text-[12px] text-muted">—</span>;
  const up = change >= 0;
  return (
    <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${up ? "bg-[#0c9a53]/10 text-[#0b7d45] dark:bg-[#3df29a]/10 dark:text-[#3df29a]" : "bg-[#d14343]/10 text-[#c43d3d] dark:bg-[#fb7185]/10 dark:text-[#fb7185]"}`}>
      <Icon name={up ? "up" : "down"} size={10} />
      {Math.abs(change).toFixed(2)}%
    </span>
  );
}

/** Price, 24h change, sparkline and (when known) USD value for one asset row. */
export function PriceCell({ token, units, hidden }: { token: TokenInfo; units: bigint | null; hidden?: boolean }) {
  const p = usePrices().data?.prices[token.underlyingSymbol];
  const value = p && units !== null ? tokens(units) * p.usd : null;
  return (
    <div className="min-w-0 text-right">
        <div className={`truncate text-[14px] tabular-nums ${hidden ? "blur-[6px] select-none" : ""}`} aria-label={hidden ? "Hidden value" : undefined}>
          {value !== null ? <RollingNumber value={fmtUsd(value)} revealed={!hidden} /> : units === null ? <span className="text-muted">—</span> : fmtUsd(null)}
        </div>
        <div className="mt-0.5 flex items-center justify-end gap-1.5 text-[12px] text-muted tabular-nums">
          <span className="truncate">{p ? <RollingNumber value={fmtUsd(p.usd)} /> : "—"}</span>
          <ChangePill change={p?.change24h} />
        </div>
    </div>
  );
}

/** 7-day sparkline for one token, shown in its own fixed column of the Assets rows. */
export function PriceChart({ token }: { token: TokenInfo }) {
  const p = usePrices().data?.prices[token.underlyingSymbol];
  return <Sparkline data={p?.sparkline ?? []} up={(p?.change24h ?? 0) >= 0} />;
}

type Totals = { usd: number; prev: number | null };

function sum(parts: { token: TokenInfo; units: bigint }[], prices: Record<string, PriceEntry> | undefined): Totals | null {
  if (!prices) return null;
  let usd = 0, prev = 0, prevOk = true;
  for (const { token, units } of parts) {
    const p = prices[token.underlyingSymbol];
    if (!p) return null;
    const v = tokens(units) * p.usd;
    usd += v;
    if (p.change24h === null) prevOk = false;
    else prev += v / (1 + p.change24h / 100);
  }
  return { usd, prev: prevOk ? prev : null };
}

const changeOf = (t: Totals | null) => (t && t.prev ? ((t.usd - t.prev) / t.prev) * 100 : null);

function EyeToggle({ id }: { id: string }) {
  const { revealed, toggleReveal } = useSession();
  const on = revealed.has(id);
  return (
    <button type="button" onClick={() => toggleReveal(id)} aria-label={on ? "Hide amount" : "Show amount"} className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-full text-ink/45 hover:bg-well hover:text-ink">
      <Icon name={on ? "eye-off" : "eye"} size={15} />
    </button>
  );
}

function TotalBlock({ label, total, hidden, note, eye }: { label: string; total: Totals | null; hidden?: boolean; note?: ReactNode; eye?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[12px] text-muted">{label}</div>
      {note ?? (
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <span className={`truncate text-[22px] leading-none tracking-[-0.03em] tabular-nums sm:text-[26px] ${hidden ? "blur-[7px] select-none" : ""}`} aria-label={hidden ? "Hidden amount" : undefined}>
            {total ? <RollingNumber value={fmtUsd(total.usd)} revealed={!hidden} /> : "—"}
          </span>
          {total && !hidden && <ChangePill change={changeOf(total)} />}
          {total && eye && <EyeToggle id={eye} />}
        </div>
      )}
    </div>
  );
}

/**
 * Portfolio value in USD for the personal wallet or a Safe. Follows the Public/Private switch:
 * public value is always shown; the private value (and the combined total) show only once the private balance is unlocked.
 */
export function PortfolioCard({ ws, subject, priv }: { ws: Workspace; subject: string; priv: { unlocked: boolean; views?: Record<string, { registered: boolean; spendable: bigint; pending: bigint }> } }) {
  const { view, revealed } = useSession();
  const acct = useAccountInfo(subject);
  const prices = usePrices().data?.prices;
  const allTokens = ws.kind === "wallet" ? [...DEFAULT_TOKENS, ...BORROW_USDC_TOKENS] : DEFAULT_TOKENS;
  const publicParts = acct.data ? allTokens.map((t) => {
    const isCircle = isBorrowUsdc(t.contract);
    const b = isCircle ? acct.data!.balances.find((x) => x.code === "USDC" && x.issuer === t.issuer) : acct.data!.balances.find((x) => x.code === t.underlyingSymbol && !x.issuer);
    return { token: t, units: BigInt(b?.amount ?? "0") };
  }) : null;
  const views = priv.views;
  const privateParts = priv.unlocked && views ? allTokens.map((t) => { const v = views[t.contract]; return { token: t, units: v?.registered ? v.spendable + v.pending : 0n }; }) : null;
  const pub = publicParts ? sum(publicParts, prices) : null;
  const prv = privateParts ? sum(privateParts, prices) : null;
  const both = pub && prv ? { usd: pub.usd + prv.usd, prev: pub.prev !== null && prv.prev !== null ? pub.prev + prv.prev : null } : null;
  const isPrivate = view === "Private";
  const main = isPrivate ? prv : pub;
  const mainHidden = isPrivate && !!prv && !revealed.has("pf:private");
  const locked = isPrivate && !priv.unlocked;
  const disconnected = ws.kind === "wallet" && !subject;
  return (
    <Card className="mt-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[13px] text-muted">
            <Icon name="dollar" size={15} /> Portfolio value · {isPrivate ? "Private" : "Public"}
          </div>
          <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2.5">
            {disconnected ? (
              <span className="text-[32px] leading-none tracking-[-0.04em] text-muted sm:text-[38px]">—</span>
            ) : locked ? (
              <span className="inline-flex items-center gap-2 text-[16px] text-ink/70"><Icon name="lock" size={16} /> Unlock the private balance to see its value</span>
            ) : (
              <>
                <span className={`truncate text-[32px] leading-none tracking-[-0.04em] tabular-nums sm:text-[38px] ${mainHidden ? "blur-[8px] select-none" : ""}`} aria-label={mainHidden ? "Hidden amount" : undefined}>
                  {main ? <RollingNumber value={fmtUsd(main.usd)} revealed={!mainHidden} /> : prices ? "—" : "…"}
                </span>
                {main && !mainHidden && <ChangePill change={changeOf(main)} />}
                {isPrivate && prv && <EyeToggle id="pf:private" />}
              </>
            )}
          </div>
          <div className="mt-2 text-[12px] text-muted">{ws.kind === "safe" ? "All tokens held by this Safe" : "All tokens in this wallet"}, in USD at current market prices.</div>
        </div>
        <div className="grid w-full grid-cols-2 gap-4 sm:w-auto sm:grid-cols-3 sm:gap-8">
          <TotalBlock label="Public" total={pub} />
          <TotalBlock label="Private" total={prv} eye="pf:private" hidden={!!prv && !revealed.has("pf:private")} note={prv ? undefined : <div className="mt-1 inline-flex items-center gap-1.5 text-[15px] text-muted"><Icon name="lock" size={14} /> Hidden</div>} />
          <TotalBlock label="Combined" total={both} hidden={!!both && !revealed.has("pf:private")} note={both ? undefined : <div className="mt-1 inline-flex items-center gap-1.5 text-[15px] text-muted"><Icon name="lock" size={14} /> Hidden</div>} />
        </div>
      </div>
    </Card>
  );
}

export type MenuItem = { label: string; icon: IconName; onSelect: () => void };

/** Three-dot icon button opening a custom rounded menu of actions for one asset. */
export function AssetMenu({ items, label = "Asset actions" }: { items: MenuItem[]; label?: string }) {
  if (items.length === 0) return null;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button type="button" aria-label={label} title={label} className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-full text-ink/50 transition-colors hover:bg-well hover:text-ink data-[state=open]:bg-well data-[state=open]:text-ink">
          <Icon name="dots" size={18} />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} collisionPadding={12} className="z-[70] min-w-[190px] rounded-2xl bg-surface p-1.5 text-ink shadow-[0_20px_50px_-12px_rgba(0,0,0,0.28)] ring-1 ring-ink/[0.08] outline-none data-[state=open]:animate-[kite-pop_120ms_ease-out]">
          {items.map((it) => (
            <DropdownMenu.Item key={it.label} onSelect={it.onSelect} className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-[14px] outline-none data-[highlighted]:bg-well">
              <Icon name={it.icon} size={16} className="text-ink/60" />
              <span className="truncate">{it.label}</span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}


