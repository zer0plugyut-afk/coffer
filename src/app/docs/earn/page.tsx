import { A, B, Callout, Code, DocPage, H2, H3, Table, UL } from "@/components/docs/doc-page";
import { EARN } from "@/lib/config";

export const metadata = { title: "Earn · Coffer (Wallet) Docs", description: "Earn interest on private USDC in a Morpho vault on Ethereum Sepolia. Your amount stays private; only batch totals are public." };

export default function Page() {
  return (
    <DocPage slug="earn">
      <p><B>Earn</B> puts private USDC to work. Coffer pools deposits into the <B>Coffer Earn USDC</B> vault, a <A href="https://morpho.org">Morpho</A> vault on Ethereum Sepolia that lends to a Morpho market. You hold your part as private <B>cEARN</B> shares. Nobody else can see how much you put in or take out. Earn is in the sidebar of your personal wallet.</p>

      <H2>Get started</H2>
      <Table
        head={["Step", "What you do"]}
        rows={[
          ["1. Get USDC", "Add USDC to your account (one signature), then claim 100 test USDC from the Earn faucet. You can claim once an hour."],
          ["2. Make it private", "Set up your private USDC once, then make some of your USDC private."],
          ["3. Deposit", "Set up your private shares once, pick an amount and deposit. The smallest deposit is 1 USDC."],
        ]}
      />
      <p>The test USDC here is NEAR Intents testnet USDC (via <A href="https://www.usetidepool.tech">Tidepool</A>, the testnet version of NEAR Intents), the one NEAR Intents moves between Stellar and Ethereum Sepolia. It is the same USDC as everywhere else in Coffer, so your cUSDC works for Earn, swaps and sends alike.</p>

      <H2>What happens to a deposit</H2>
      <p>Each deposit shows its progress in <B>Your deposits and withdrawals</B>, with the time of each step in your own time zone and a link to each transaction:</p>
      <UL>
        <li><B>Batched</B>: Earn checked your private payment and added it to the next batch.</li>
        <li><B>Unwrapped</B>: Earn took the batch total out of the private USDC pool, back to public Stellar USDC.</li>
        <li><B>Bridging</B>: the batch is routed through NEAR Intents to USDC on Ethereum Sepolia. This takes about a minute.</li>
        <li><B>In vault</B>: the Sepolia USDC is deposited into the Coffer Earn USDC Morpho vault and earning. Earn then sends you your private cEARN shares.</li>
      </UL>
      <H3>Withdrawing</H3>
      <p>Pick how many shares to withdraw. The steps run the other way: <B>Batched</B>, <B>Out of vault</B>, <B>Bridging</B> and <B>Back in wallet</B>. If the market doesn&apos;t have enough free USDC for your withdrawal, Earn repays part of the test loan first. Your USDC arrives as a pending private balance, so use <B>Move to spendable</B> before you use it.</p>

      <H2>The numbers on the page</H2>
      <Table
        head={["Number", "Meaning"]}
        rows={[
          ["Total in vault", "All USDC in the Coffer Earn USDC vault."],
          ["Supply APY", "Yearly interest the vault earns now: the market's borrow rate times how much of it is lent out."],
          ["Utilization", "How much of the market's USDC is lent out."],
          ["Share price", "USDC per share. It goes up as interest comes in."],
          ["Your position", "Your shares and what they are worth, read on your device. Coffer's server never sends it to you."],
        ]}
      />
      <p>The chart shows the share price and the APY over time. Earn records them every few minutes.</p>

      <H2>Who can see what</H2>
      <UL>
        <li><B>Public:</B> each batch total (when it is unwrapped, bridged and put in the vault) and the accounts that send to Earn.</li>
        <li><B>Private:</B> how much each person deposits, withdraws or holds. Your deposit is a private send, and your shares arrive as private sends.</li>
        <li><B>Coffer&apos;s Earn service</B> reads the amount of each private payment it receives so it can give you the right number of shares. The app gets only a copy of your amount locked to your own key.</li>
      </UL>
      <Callout title="Fees">Each bridge trip through NEAR Intents costs about 0.26%, so a deposit and a withdrawal together cost about 0.5%.</Callout>

      <H2>Names in the app and on chain</H2>
      <Table
        head={["In Coffer", "On chain"]}
        rows={[
          ["Deposit / Withdraw (your side)", <Code key="t">confidential_transfer</Code>],
          ["Unwrapped", <Code key="w">withdraw</Code>],
          ["In vault", <Code key="d">deposit</Code>],
          ["Out of vault", <Code key="r">redeem</Code>],
        ]}
      />

      <H2>Addresses</H2>
      <Table
        head={["What", "Address"]}
        rows={[
          ["Earn batcher (Stellar)", <Code key="b">{EARN.batcher}</Code>],
          ["cUSDC (private USDC)", <Code key="u">{EARN.cUsdc}</Code>],
          ["cEARN shares", <Code key="e">{EARN.cEarn}</Code>],
          ["Coffer Earn USDC vault (Sepolia)", <Code key="v">{EARN.sepolia.vault}</Code>],
          ["Morpho market id (Sepolia)", <Code key="m">{EARN.sepolia.market.id}</Code>],
        ]}
      />
    </DocPage>
  );
}
