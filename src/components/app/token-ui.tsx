"use client";

import { Lock } from "@phosphor-icons/react";
import { BORROW_USDC_TOKEN, BORROW_BLEND_USDC_TOKEN, isBorrowUsdc, isCofferToken, publicBalanceFor, fmtAmount, DEFAULT_TOKENS, tokenLogo, type TokenInfo } from "@/lib/config";
import { KiteSelect } from "../kite/select";

/** Official token logo stored in /public/tokens, with a small lock badge for the confidential version. */
export function TokenLogo({ symbol, size = 36 }: { symbol: string; size?: number }) {
  const locked = /^c[A-Z]/.test(symbol);
  const badge = Math.max(14, Math.round(size * 0.46));
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={tokenLogo(symbol)} alt={`${symbol} logo`} width={size} height={size} className="rounded-full" draggable={false} />
      {locked && (
        <span className="absolute -right-0.5 -bottom-0.5 grid place-items-center rounded-full bg-ink text-on-ink ring-2 ring-surface" style={{ width: badge, height: badge }} aria-hidden>
          <Lock size={Math.round(badge * 0.62)} weight="fill" />
        </span>
      )}
    </span>
  );
}

/** Rounded token picker. `side` picks the confidential symbol (cUSDC) or the public one (USDC). */
export function TokenPicker({ value, onChange, side = "confidential", tokens = DEFAULT_TOKENS, label = "Token", balances }: { value: string; onChange: (contract: string) => void; side?: "confidential" | "public"; tokens?: TokenInfo[]; label?: string; balances?: readonly { code: string; issuer: string | null; amount: string }[] }) {
  return (
    <KiteSelect
      value={value}
      onChange={onChange}
      label={label}
      className="w-full"
      options={tokens.map((t) => {
        const sym = side === "confidential" ? t.symbol : t.underlyingSymbol;
        const source =
          t.underlyingSymbol !== "USDC" ? null :
          t.contract === BORROW_BLEND_USDC_TOKEN.contract ? "Blend Testnet" :
          t.contract === BORROW_USDC_TOKEN.contract ? "Circle Testnet" :
          isCofferToken(t.contract) ? "Coffer faucet" : null;
        const description = source ?? tokenName(t);
        return {
          value: t.contract,
          label: (
            <span className="flex items-center gap-2">
              <TokenLogo symbol={sym} size={22} />
              <span>{sym}</span>
              {sym !== description && <span className="text-[12px] text-muted">{description}</span>}
              {!balances && isBorrowUsdc(t.contract) && (
                <span className="rounded-full bg-well px-1.5 py-0.5 text-[11px] leading-none text-muted ring-1 ring-inset ring-ink/[0.06]">{t.contract === BORROW_BLEND_USDC_TOKEN.contract ? "Blend Borrow" : "XOXNO Borrow"}</span>
              )}
              {balances && <span className="ml-auto pl-2 text-[12px] tabular-nums">{fmtAmount(publicBalanceFor(balances, t)?.amount ?? "0", t.decimals, 2)}</span>}
            </span>
          ),
        };
      })}
    />
  );
}

export const tokenName = (t: TokenInfo) => `${t.name.replace("Confidential ", "")}`;
