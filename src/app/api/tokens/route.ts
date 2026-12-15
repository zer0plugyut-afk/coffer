import { CONTRACTS } from "@/lib/config";
import { contractLive } from "@/lib/server/chain";
import { db } from "@/lib/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Row = { contract: string; symbol: string; name: string; underlying: string; underlying_symbol: string; decimals: number; factory: string };

/** Confidential tokens Coffer supports (from the shared factory), each checked live on Stellar Testnet. */
export async function GET() {
  const rows = db().prepare("SELECT * FROM tokens ORDER BY added_at").all() as Row[];
  const [factoryLive, ...live] = await Promise.all([contractLive(CONTRACTS.factory), ...rows.map((r) => contractLive(r.contract))]);
  return Response.json({
    factory: { contract: CONTRACTS.factory, live: factoryLive },
    verifier: CONTRACTS.verifier,
    auditorRegistry: CONTRACTS.auditor,
    tokens: rows.map((r, i) => ({
      contract: r.contract, symbol: r.symbol, name: r.name, underlying: r.underlying, underlyingSymbol: r.underlying_symbol,
      decimals: r.decimals, factory: r.factory, live: live[i],
    })),
  });
}
