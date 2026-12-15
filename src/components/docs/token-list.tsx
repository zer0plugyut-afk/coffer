import { DEFAULT_TOKENS } from "@/lib/config";
import { TokenLogo } from "@/components/app/token-ui";
import { Addr } from "./doc-page";
import { CopyButton } from "@/components/app/bits";

const PUBLIC_NAMES: Record<string, string> = { XLM: "Stellar Lumens", USDC: "USD Coin", EURC: "Euro Coin", WBTC: "Wrapped Bitcoin", USDT: "Tether USD" };

/** Grid of the 5 supported tokens with logos: public token → confidential token. */
export function SupportedTokens() {
  return (
    <div className="my-4 grid gap-2 sm:grid-cols-2">
      {DEFAULT_TOKENS.map((t) => (
        <div key={t.contract} className="flex min-w-0 items-center gap-3 rounded-2xl bg-surface px-3.5 py-2.5 ring-1 ring-inset ring-ink/[0.07]">
          <TokenLogo symbol={t.underlyingSymbol} size={32} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] text-ink">{t.underlyingSymbol}</div>
            <div className="truncate text-[12px] text-muted">{PUBLIC_NAMES[t.underlyingSymbol] ?? t.underlyingSymbol}</div>
          </div>
          <span className="text-[13px] text-muted" aria-hidden>→</span>
          <TokenLogo symbol={t.symbol} size={32} />
          <div className="min-w-0">
            <div className="truncate text-[14px] text-ink">{t.symbol}</div>
            <div className="truncate text-[12px] text-muted">private</div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function DocTokenLogo({ symbol, size = 22 }: { symbol: string; size?: number }) {
  return <TokenLogo symbol={symbol} size={size} />;
}

/** Address link to Stellar Expert Testnet plus a copy button. */
export function AddrCopy({ value }: { value: string }) {
  return (
    <span className="flex min-w-0 items-start gap-1">
      <Addr value={value} />
      <CopyButton value={value} label="Copy address" className="-mt-1" />
    </span>
  );
}
