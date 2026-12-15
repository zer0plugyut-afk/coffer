import { A, B, Callout, Cards, Code, DocPage, H2, Table, UL } from "@/components/docs/doc-page";
import { SupportedTokens } from "@/components/docs/token-list";

export const metadata = { title: "Docs · Coffer", description: "What Coffer is, how personal wallets and Confidential Safes fit together, and what stays hidden on Stellar." };

export default function DocsOverview() {
  return (
    <DocPage slug="">
      <p>
        Coffer is a wallet for <B>confidential tokens</B> on Stellar Testnet. It keeps balances and payment amounts private, while the Stellar network still checks every payment with a zero-knowledge proof. You can use it on your own, as a <B>personal confidential wallet</B>, or together with others, as a <B>Confidential Safe</B> where a set number of co-signers must approve before anything moves.
      </p>

      <H2>Supported tokens</H2>
      <p>
        Coffer supports <B>5 tokens</B> on Stellar Testnet. Each public token has a private version, shown with a small lock on its logo:
      </p>
      <SupportedTokens />
      <p>
        Each token keeps its own private balance. Shielding USDC gives you cUSDC, and shielding XLM gives you cXLM. You pick the token when you shield, unshield, merge, send privately or send publicly. The Testnet faucet in <B>Add funds</B> and on the Assets page gives you test XLM from Friendbot and test USDC, EURC, WBTC and USDT from Coffer.
      </p>

      <H2>Two ways to hold private funds</H2>
      <Cards
        items={[
          { title: "Personal confidential wallet", href: "/docs/personal-wallet", body: "Your own private balance. Shield any of the 5 public tokens into it, send privately to other Coffer users or Safes, and unshield back to the public token. Only you can move it." },
          { title: "Confidential Safe", href: "/docs/confidential-safes", body: "A shared account on Stellar with a private balance. You choose the co-signers and how many must approve, for example 2 of 3. Each Safe has its own auditor so every co-signer can read its history." },
        ]}
      />
      <p>
        The two work together. A personal wallet can shield funds straight into a Safe, and any wallet can send privately to a Safe. Safes can send privately to wallets or to other Safes.
      </p>

      <H2>What stays private and what stays public</H2>
      <Table
        head={["On Stellar", "Who can see it"]}
        rows={[
          ["Addresses of the sender and recipient", "Everyone"],
          ["That a private payment, shield, merge or unshield happened, and when", "Everyone"],
          ["Amounts of shields and unshields (they move public tokens)", "Everyone"],
          ["Amounts of private payments", "The sender, the recipient, and their auditors"],
          ["Private balances", "The owner (for a Safe: its co-signers) and the account's auditor"],
        ]}
      />

      <H2>What you can do in Coffer</H2>
      <UL>
        <li><B>Shield</B> any of the 5 public tokens (XLM, USDC, EURC, WBTC, USDT) into its private balance, and <B>unshield</B> it back.</li>
        <li><B>Send privately</B> to another wallet or a Safe. The amount is hidden on chain.</li>
        <li><B>Merge pending</B> incoming funds so they become spendable.</li>
        <li>Create a <B>Confidential Safe</B>, <B>propose</B> transactions, <B>approve</B> or <B>reject</B> them, and <B>execute</B> them once enough co-signers have signed.</li>
        <li><B>Share a proof</B> of one payment&apos;s amount as a one-click link anyone can open and check, and <B>check</B> proofs others send you.</li>
        <li>Use the <B>Auditor view</B> to read every amount bound to an auditor ID, with that auditor's key.</li>
        <li>Keep an <B>address book</B>, and see activity in the viewer's own time zone.</li>
      </UL>

      <H2>Built on</H2>
      <p>
        Coffer uses OpenZeppelin's Stellar confidential token contracts (version 0.8.0) and the <Code>stellar-confidential-token-sdk</Code>. Proofs are made in your browser with Noir and UltraHonk. The private tokens are <B>cXLM</B>, <B>cUSDC</B>, <B>cEURC</B>, <B>cWBTC</B> and <B>cUSDT</B>, each a confidential wrapper over its public token. See <A href="/docs/testnet-contracts">Stellar Testnet Contracts &amp; Tokens</A> for addresses.
      </p>
      <Callout tone="info" title="Testnet only">Coffer runs on Stellar Testnet. Test tokens have no value, so you can try everything freely.</Callout>

      <H2>Where to start</H2>
      <p>New here? Follow the <A href="/docs/getting-started">Quick Start</A>. To understand the cryptography, read <A href="/docs/privacy-model">How Privacy Works</A>.</p>
    </DocPage>
  );
}
