import { A, B, Callout, Code, DocPage, H2, H3, Table, UL } from "@/components/docs/doc-page";
import { SupportedTokens } from "@/components/docs/token-list";

export const metadata = { title: "Personal Confidential Wallet · Coffer (Wallet) Docs", description: "Shield, merge, send privately, unshield, and switch between private and public views." };

export default function Page() {
  return (
    <DocPage slug="personal-wallet">
      <p>Your personal wallet holds 5 tokens: XLM, USDC, EURC, WBTC and USDT. Each has a <B>public</B> balance, which anyone can see, and a <B>private</B> balance (cXLM, cUSDC, cEURC, cWBTC or cUSDT), which is encrypted. One private token is always backed by one public token held by its confidential token contract.</p>

      <H2>Spendable and pending</H2>
      <p>The private balance has two parts:</p>
      <Table
        head={["Part", "What it holds", "What you can do with it"]}
        rows={[
          ["Spendable", "Funds you have merged", "Send privately or unshield"],
          ["Pending", "Funds you shielded, and private payments you received", "Merge them to make them spendable"],
        ]}
      />
      <p>Splitting the balance this way lets people send you money without knowing or changing your current balance. See <A href="/docs/privacy-model">How Privacy Works</A>.</p>

      <H2>Actions</H2>
      <p>Press <B>New transaction</B> to open the list of actions.</p>
      <H3>Shield</H3>
      <p>Pick a token, then move it from your public balance into your private balance. The shielded amount is public, because it leaves your public balance. It lands in <B>pending</B>. The first shield also sets up your private balance.</p>
      <H3>Merge pending</H3>
      <p>Adds everything in <B>pending</B> to <B>spendable</B>. Do this after shielding and after receiving private payments.</p>
      <H3>Send privately</H3>
      <p>Pick a private token and send it to another Coffer wallet or to a Safe. Enter a <B>G…</B> account or a <B>C…</B> Safe address. The recipient must have a private balance set up for that token. The amount is hidden on chain, and it arrives in the recipient&apos;s <B>pending</B> balance. Your browser makes the proof, which takes a few seconds.</p>
      <H3>Unshield</H3>
      <p>Turns a spendable private token back into its public token in your own account. The amount becomes public at that point.</p>
      <H3>Add funds</H3>
      <p>Shows your address and a QR code so others can pay you, and lets you get test XLM, USDC, EURC, WBTC and USDT from the Testnet faucet.</p>

      <H2>Names used on Stellar</H2>
      <p>Coffer uses plain names in the app. Each one matches a call on the OpenZeppelin confidential token contracts:</p>
      <Table
        head={["In Coffer", "Contract call"]}
        rows={[
          ["Shield", <Code key="a">deposit</Code>],
          ["Unshield", <Code key="b">withdraw</Code>],
          ["Private Send (Send privately)", <Code key="c">confidential_transfer</Code>],
          ["Move to spendable (Merge pending)", <Code key="d">merge</Code>],
        ]}
      />

      <H2>Portfolio value and prices</H2>
      <p>The Home and Assets pages show a <B>Portfolio value</B> card with the USD value of all your tokens. It follows the <B>Private</B> / <B>Public</B> switch. The public value is always shown. The private value, and the combined total of public and private, show once your private balance is unlocked, and stay blurred until you reveal them. The card also shows the 24-hour change of the total.</p>
      <p>Each asset row shows its price in USD, the USD value of what you hold, a small 24-hour change label (green when up, red when down) and a small 7-day price line. Private tokens use the price of the public token behind them. Prices are fetched and cached by Coffer&apos;s server and refreshed about every minute.</p>

      <H2>Token menu</H2>
      <p>Each token row ends with a <B>three-dot</B> button. It opens a menu for that token: <B>Shield</B>, <B>Send privately</B> and <B>Send publicly</B> in the Public view, and <B>Send privately</B>, <B>Shield</B> and <B>Unshield</B> in the Private view. The token is already picked when the action opens. If the private balance for that token isn&apos;t set up yet, the setup step comes first.</p>

      <H2>Supported tokens</H2>
      <p>Shielding turns each public token into its private version:</p>
      <SupportedTokens />

      <H2>Private and Public views</H2>
      <p>The <B>Private</B> / <B>Public</B> switch at the top of the app changes which balance the Home and Assets pages show. Private shows the spendable and pending balance of each private token. Public shows your public balance of each token.</p>

      <H2>Hiding and showing amounts</H2>
      <p>Private amounts are blurred on screen until you press the <B>eye</B> button next to them. <B>Reveal all</B> shows every amount on the page. This only changes what is shown on your screen; on chain the amounts stay encrypted either way.</p>

      <H2>Transactions</H2>
      <p>
        The <B>Transactions</B> page lists your private-balance activity: setup, shields, merges, private payments and unshields. For private payments you sent or received, Coffer decrypts the amount on your device. Each merge shows as <B>Moved to spendable</B> with the amount it moved, for example &quot;Moved 5.00 cXLM to spendable&quot;. Merges are also shown with their amount on your read-only viewing link. Each private payment has a <B>Share proof</B> button that makes a one-click link anyone can open to check the amount; see <A href="/docs/selective-disclosure">Selective Disclosure Proofs</A>.
      </p>
      <Callout tone="tip" title="Receiving privately">Share your address. The sender needs you to have set up your private balance first. After a payment arrives, merge pending to spend it.</Callout>

      <H2>Address book</H2>
      <p>Save names for addresses you use often. Saved names appear in place of shortened addresses across Coffer.</p>
      <UL>
        <li>Add a name and a Stellar account address (<B>G…</B>).</li>
        <li>Remove entries you no longer need.</li>
      </UL>
    </DocPage>
  );
}
