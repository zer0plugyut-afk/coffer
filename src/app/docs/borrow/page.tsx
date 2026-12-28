import { A, B, DocPage, H2, H3, Table, UL } from "@/components/docs/doc-page";
import { AddrCopy } from "@/components/docs/token-list";
import { BORROW } from "@/lib/config";

export const metadata = {
  title: "Private Borrow · Coffer (Wallet) Docs",
  description: "Supply encrypted cUSDC or cXLM collateral and borrow privately on Blend Testnet v2.1 and XOXNO Lending on Stellar Testnet.",
};

export default function Page() {
  return (
    <DocPage slug="borrow">
      <p>
        <B>Borrow</B> lets you post encrypted collateral (<B>cUSDC</B> or <B>cXLM</B>) and borrow privately on Stellar Testnet across{" "}
        <A href={BORROW.venues.blend.url}>Blend</A> (Testnet v2.1) and{" "}
        <A href={BORROW.venues.xoxno.url}>XOXNO Lending</A> (Testnet Spoke 2). Coffer pools collateral and loans through a shared vault so the public Stellar ledger never links your wallet to your personal LTV or liquidation price.
      </p>

      <H2>Getting started</H2>
      <Table
        head={["Step", "What you do"]}
        rows={[
          ["1. Shield collateral", "Get public Testnet XLM from Friendbot, Blend Testnet USDC from the Blend USDC faucet in Borrow (Blend v2.1), or Circle Testnet USDC from faucet.circle.com (XOXNO Lending), then shield it into private cXLM or cUSDC."],
          ["2. Pick a lending venue", "Choose Blend Testnet v2.1 or XOXNO Lending. Each card shows live Stellar TVL from DefiLlama, live Testnet borrow APRs, and max LTV."],
          ["3. Review safety & borrow", "Enter your collateral and borrow amounts (or pick a 25%, 50%, or 70% target). Check your live LTV, health factor, and exact liquidation price before signing."],
        ]}
      />

      <H2>LTV, Health Factor & Liquidation Price</H2>
      <UL>
        <li><B>Loan-to-Value (LTV)</B>: Your borrowed value divided by your collateral value. Coffer caps new loans below each venue&apos;s maximum LTV so every loan starts healthy.</li>
        <li><B>Health Factor</B>: Measures how far your loan is from liquidation. Above 1.5 is healthy; below 1.0 can be liquidated.</li>
        <li><B>Liquidation Price</B>: The exact XLM price in USD where your health factor reaches 1.0. If you post cUSDC to borrow cXLM, your loan is at risk if XLM rises above that price. If you post cXLM to borrow cUSDC, your loan is at risk if XLM falls below that price.</li>
      </UL>

      <H3>Encrypted Collateral Top-Ups</H3>
      <p>
        If the market moves against your position, click <B>Top up</B> on any active loan to send additional encrypted collateral. Coffer previews your new lower LTV, higher health factor, and safer liquidation price before you confirm.
      </p>

      <H3>Repaying & Withdrawing Collateral</H3>
      <p>
        Click <B>Repay</B> on any active loan to send encrypted cXLM or cUSDC back to the vault. Repaying in full automatically returns your locked collateral to your private wallet.
      </p>

      <H2>Borrow contracts on Stellar Testnet</H2>
      <Table
        head={["Contract", "Address"]}
        rows={[
          ["Blend Testnet v2.1 Pool", <AddrCopy key="bp" value={BORROW.venues.blend.pool} />],
          ["Blend v2.1 Oracle", <AddrCopy key="bo" value={BORROW.venues.blend.oracle} />],
          ["XOXNO Lending Controller", <AddrCopy key="xc" value={BORROW.venues.xoxno.controller} />],
          ["XOXNO Lending Pool", <AddrCopy key="xp" value={BORROW.venues.xoxno.pool} />],
                    ["Circle Testnet USDC SAC (XOXNO Lending)", <AddrCopy key="cu2" value={BORROW.circleUsdcSac} />],
          ["Circle Testnet cUSDC Wrapper (XOXNO Lending)", <AddrCopy key="ccu" value={BORROW.cCircleUsdc} />],
          ["Blend Testnet USDC SAC (Blend v2.1)", <AddrCopy key="bu" value={BORROW.blendUsdcSac} />],
          ["Blend Testnet cUSDC Wrapper (Blend v2.1)", <AddrCopy key="bcu" value={BORROW.cBlendUsdc} />],
        ]}
      />
    </DocPage>
  );
}
