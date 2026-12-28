import { A, B, Callout, DocPage, H2, Table } from "@/components/docs/doc-page";
import { AddrCopy, DocTokenLogo, SupportedTokens } from "@/components/docs/token-list";
import { BORROW, CONTRACTS, DEFAULT_TOKENS, EARN, OPERATOR, SAFE_WASM_HASH } from "@/lib/config";

export const metadata = { title: "Stellar Testnet Contracts & Tokens · Coffer (Wallet) Docs", description: "Every contract and token Coffer uses on Stellar Testnet, with addresses." };

export default function Page() {
  return (
    <DocPage slug="testnet-contracts">
      <p>Coffer runs on Stellar Testnet and uses OpenZeppelin&apos;s Stellar confidential token contracts, version 0.8.0. Every address below links to Stellar Expert.</p>

      <H2>Confidential tokens</H2>
      <SupportedTokens />
      <div className="my-4 space-y-3">
        {DEFAULT_TOKENS.map((t) => (
          <div key={t.contract} className="rounded-2xl bg-surface p-4 ring-1 ring-inset ring-ink/[0.07] sm:p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <DocTokenLogo symbol={t.symbol} size={28} />
                  <span className="text-[15px] text-ink">{t.symbol}</span>
                  <span className="text-[12px] text-muted">confidential token</span>
                </div>
                <div className="mt-2"><AddrCopy value={t.contract} /></div>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <DocTokenLogo symbol={t.underlyingSymbol} size={28} />
                  <span className="text-[15px] text-ink">{t.underlyingSymbol}</span>
                  <span className="text-[12px] text-muted">{t.underlyingSymbol === "XLM" ? "native token" : "public test token"}</span>
                </div>
                <div className="mt-2"><AddrCopy value={t.underlying} /></div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <p>
        Coffer has <B>5 confidential tokens</B> on Testnet: <B>cXLM</B>, <B>cUSDC</B>, <B>cEURC</B>, <B>cWBTC</B> and <B>cUSDT</B>. Each one is a confidential wrapper over its public token. Shielding locks the public token in the confidential token contract and credits the same amount as the private version. Unshielding does the reverse. Each token keeps its own private balance, so shielding USDC gives you cUSDC, not cXLM.
      </p>

      <H2>Contracts</H2>
      <Table
        head={["Contract", "What it does", "Address"]}
        rows={[
          ["Confidential Token Factory", "OpenZeppelin's demo factory. Coffer deployed all 5 confidential tokens through it.", <AddrCopy key="f" value={CONTRACTS.factory} />],
          ["Coffer Swap", "Coffer's swap contract. Settles both private payments of a swap in one call.", <AddrCopy key="sw" value={CONTRACTS.swap} />],
          ["Proof verifier", "Checks the zero-knowledge proofs for setup, private transfers, unshields and disclosures.", <AddrCopy key="v" value={CONTRACTS.verifier} />],
          ["Auditor registry (Coffer)", "OpenZeppelin's ConfidentialAuditor contract, deployed by Coffer. ID 0 is Coffer's Testnet auditor; each Safe gets its own ID.", <AddrCopy key="r" value={CONTRACTS.auditor} />],
          ["XLM Stellar Asset Contract", "The standard contract for native XLM, used when shielding and unshielding.", <AddrCopy key="x" value={CONTRACTS.xlmSac} />],
          ["Test USDC", "Classic Stellar Testnet USDC (USDC:GDXABUSRHP4YA5CELHLNJQ4M3TX2BSJ6PEMDFCG2RA4PQLAQLRMFFQAN) through its Stellar Asset Contract. Backs cUSDC.", <AddrCopy key="tu" value={DEFAULT_TOKENS.find((t) => t.underlyingSymbol === "USDC")!.underlying} />],
          ["Test EURC", "Coffer's mintable test EURC. The Testnet faucet mints it.", <AddrCopy key="te" value={DEFAULT_TOKENS.find((t) => t.underlyingSymbol === "EURC")!.underlying} />],
          ["Test WBTC", "Coffer's mintable test WBTC. The Testnet faucet mints it.", <AddrCopy key="tw" value={DEFAULT_TOKENS.find((t) => t.underlyingSymbol === "WBTC")!.underlying} />],
          ["Test USDT", "Classic Stellar Testnet USDT (USDT:GDXABUSRHP4YA5CELHLNJQ4M3TX2BSJ6PEMDFCG2RA4PQLAQLRMFFQAN) through its Stellar Asset Contract. Backs cUSDT.", <AddrCopy key="tt" value={DEFAULT_TOKENS.find((t) => t.underlyingSymbol === "USDT")!.underlying} />],
          ["Blend Testnet v2.1 Pool", <>Native Stellar Testnet lending pool (<A href={EARN.venues.blend.url}>Blend</A>) used by Coffer Earn for batched XLM yield.</>, <AddrCopy key="bp" value={EARN.venues.blend.pool} />],
          ["DeFindex XLM Vault", <>Native Stellar Testnet yield vault (<A href={EARN.venues.defindex.url}>DeFindex</A>) used by Coffer Earn for batched XLM yield.</>, <AddrCopy key="dv" value={EARN.venues.defindex.vault} />],
          ["cBLEND shares", "Confidential share token issued for batched Earn positions on Blend Testnet v2.1.", <AddrCopy key="cb" value={EARN.venues.blend.shareToken} />],
          ["cDFX shares", "Confidential share token issued for batched Earn positions on DeFindex XLM Vault.", <AddrCopy key="cd" value={EARN.venues.defindex.shareToken} />],
          ["Registry manager", "The Coffer account that manages the auditor registry and pays for Safe auditor registrations.", <AddrCopy key="o" value={OPERATOR} />],
        ]}
      />

      <H2>Safe contract</H2>
      <p>
        Every Coffer Safe is its own contract, deployed from the same Coffer Safe code. There is no separate Safe factory: Coffer deploys each Safe directly from the uploaded code. The code hash is:
      </p>
      <p className="break-all font-mono text-[13px] text-ink">{SAFE_WASM_HASH}</p>
      <p>The Safe contract stores its name, co-signers and threshold, and approves an action only when enough listed co-signers have signed it.</p>

      <H2>Testnet faucet</H2>
      <p>
        The faucet in <B>Add funds</B> and on the Assets page gives you test tokens in one click. <B>XLM</B> comes from Stellar Testnet Friendbot, which sends 10,000 test XLM to a new account once. <B>USDC</B> and <B>USDT</B> are Stellar Testnet classic test assets: the faucet adds them to your account (one signature, a trustline) and sends 10,000 of each from Coffer&apos;s float. <B>EURC</B> gives 10,000 and <B>WBTC</B> gives 1, minted by Coffer to your account. Get test XLM first, because a new account needs it before it can hold the other test tokens. All test tokens have no value.
      </p>
      <Callout tone="info">Coffer&apos;s backend reads and submits transactions through its own API, so your browser never talks to Stellar RPC directly.</Callout>
      <p>See also: <A href="/docs/getting-started">Quick Start</A>.</p>
    </DocPage>
  );
}
