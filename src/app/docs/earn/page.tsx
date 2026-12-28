import { A, B, Code, DocPage, H2, H3, Table, UL } from "@/components/docs/doc-page";
import { AddrCopy } from "@/components/docs/token-list";
import { EARN } from "@/lib/config";

export const metadata = {
  title: "Earn · Coffer (Wallet) Docs",
  description: "Earn yield on private XLM natively on Stellar Testnet with Blend and DeFindex. Your amount stays private; only batch totals are public.",
};

export default function Page() {
  return (
    <DocPage slug="earn">
      <p>
        <B>Earn</B> puts private <B>cXLM</B> to work natively on Stellar Testnet. Choose between{" "}
        <A href={EARN.venues.blend.url}>Blend</A> (the Testnet v2.1 lending pool) and{" "}
        <A href={EARN.venues.defindex.url}>DeFindex</A> (the XLM yield vault). Coffer pools deposits into batches so your personal amount stays private and only batch totals touch the pool or vault. You hold your part as private <B>cBLEND</B> (Blend) or <B>cDFX</B> (DeFindex) shares. Earn is in the sidebar of your personal wallet.
      </p>

      <H2>Get started</H2>
      <Table
        head={["Step", "What you do"]}
        rows={[
          ["1. Shield XLM", "Claim free test XLM from Friendbot if needed, set up private cXLM and cBLEND / cDFX shares once, then shield XLM into private cXLM and merge it to spendable."],
          ["2. Pick a venue", "Select Blend or DeFindex at the top of the Earn page. Both cards show live Stellar TVL from DefiLlama, live Testnet pool TVL priced in USD, and direct contract links."],
          ["3. Deposit", "Enter how much cXLM to deposit (minimum 1 cXLM) and confirm. Your private payment goes to Coffer's Earn batcher."],
        ]}
      />

      <H2>What happens to a deposit</H2>
      <p>Each deposit shows its progress in <B>Your Earn activity</B>, with timestamps and Stellar Expert links:</p>
      <UL>
        <li><B>Batched</B>: Earn verified your private cXLM transfer and grouped it into the next batch for your chosen venue.</li>
        <li><B>Unwrapped</B>: Earn unwrapped only the batch total back to native XLM on Stellar Testnet.</li>
        <li><B>In vault</B>: Earn supplied the native XLM directly into the Blend Testnet v2.1 pool or deposited it into the DeFindex XLM vault, then sent you your private cBLEND or cDFX shares.</li>
      </UL>

      <H3>Withdrawing</H3>
      <p>
        Switch to <B>Withdraw</B>, pick the venue you deposited into, and enter how many <B>cBLEND</B> or <B>cDFX</B> shares to redeem. The steps run natively on Stellar in reverse: <B>Batched</B>, <B>Out of vault</B>, and <B>Back in wallet</B>. Your returned cXLM arrives as a pending private balance; merge it to spend.
      </p>

      <H2>The numbers on the page</H2>
      <Table
        head={["Number", "Meaning"]}
        rows={[
          ["Stellar TVL", "Live protocol TVL on Stellar from DefiLlama for Blend and DeFindex."],
          ["Testnet Pool TVL", "Real on-chain XLM held in the Blend Testnet v2.1 XLM reserve or DeFindex XLM vault, priced in USD at the live XLM price."],
          ["Supply APR & Utilization", "Live on-chain interest rate and reserve utilization read directly from Blend Testnet v2.1 on Stellar."],
          ["Share price", "Live XLM per cBLEND or cDFX share for the selected venue."],
          ["History chart", "Real 90-day Stellar TVL history from DefiLlama for the selected venue."],
          ["Your position", "Your private cBLEND or cDFX shares and cXLM balance, decrypted locally on your device."],
        ]}
      />

      <H2>Who can see what</H2>
      <UL>
        <li><B>Public:</B> each batch total when unwrapped and supplied to Blend or DeFindex on Stellar Testnet, plus the accounts that send to the batcher.</li>
        <li><B>Private:</B> how much each individual user deposits, withdraws, or holds. Your deposit and your cEARN shares are confidential transfers.</li>
        <li><B>Coffer&apos;s Earn service</B> decrypts incoming batcher transfers only to calculate exact share splits. The web API returns only your own sealed amount locked to your viewing key.</li>
      </UL>

      <H2>Names in the app and on chain</H2>
      <Table
        head={["In Coffer", "On chain (Stellar Testnet)"]}
        rows={[
          ["Deposit / Withdraw (your side)", <Code key="t">confidential_transfer</Code>],
          ["Unwrapped", <Code key="w">withdraw</Code>],
          ["Blend supply / withdraw", <Code key="b">submit</Code>],
          ["DeFindex deposit / withdraw", <Code key="d">deposit / withdraw</Code>],
        ]}
      />

      <H2>Contracts &amp; addresses (Stellar Testnet)</H2>
      <Table
        head={["What", "Address"]}
        rows={[
          ["Blend Testnet v2.1 Pool", <AddrCopy key="bp" value={EARN.venues.blend.pool} />],
          ["DeFindex XLM Vault", <AddrCopy key="dv" value={EARN.venues.defindex.vault} />],
          ["DeFindex Blend XLM Strategy", <AddrCopy key="ds" value={EARN.venues.defindex.strategy} />],
          ["Earn batcher", <AddrCopy key="b" value={EARN.batcher} />],
          ["cXLM (private XLM)", <AddrCopy key="x" value={EARN.cDeposit} />],
          ["cBLEND shares (Blend)", <AddrCopy key="eb" value={EARN.venues.blend.shareToken} />],
          ["cDFX shares (DeFindex)", <AddrCopy key="ed" value={EARN.venues.defindex.shareToken} />],
        ]}
      />
    </DocPage>
  );
}
