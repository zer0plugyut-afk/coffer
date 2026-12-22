import { A, B, Callout, DocPage, H2, Steps, UL } from "@/components/docs/doc-page";
import { SupportedTokens } from "@/components/docs/token-list";

export const metadata = { title: "Quick Start · Coffer (Wallet) Docs", description: "Connect a wallet, get test tokens, unlock your private key and set up your private balance." };

export default function Page() {
  return (
    <DocPage slug="getting-started">
      <p>This page takes you from opening Coffer to having a private balance ready to use. It takes a few minutes.</p>

      <H2>Connect a wallet</H2>
      <Steps
        items={[
          { title: "Open the app", body: <>Go to <A href="/app">the app</A> and press <B>Connect</B>.</> },
          { title: "Choose how to sign in", body: <><B>Varial Wallet</B>: use the Varial Wallet browser extension, set to the Testnet network. <B>Create wallet with passkey</B>: Coffer makes a Stellar wallet that you unlock with Face ID, Touch ID or your device passkey. It is saved securely on this device, and you can back up its recovery key. Or <B>Use a test key</B>: Coffer makes a Stellar key that is saved only in this browser. It is handy for trying things out.</> },
          { title: "See your accounts", body: <>The <B>Your Accounts &amp; Safes</B> page shows your personal wallet and any Safes you use. Open your personal wallet to continue.</> },
        ]}
      />
      <Callout tone="warn" title="Test keys and passkey wallets live in this browser">If you clear your browser data, a test key or passkey wallet is gone unless you saved its key. Back it up in <B>Settings</B>. See <A href="/docs/faq">FAQ &amp; Key Safety</A>.</Callout>

      <H2>Get test tokens</H2>
      <p>
        Press <B>New transaction</B> and choose <B>Add funds</B>. The Testnet faucet there lists all 5 tokens, and the same faucet is on the Assets page:
      </p>
      <UL>
        <li><B>XLM</B>: press the faucet button next to XLM. Coffer asks the Stellar Testnet <B>Friendbot</B> to send 10,000 test XLM to your address. Friendbot funds each new account once.</li>
        <li><B>USDC</B>, <B>EURC</B>, <B>WBTC</B> and <B>USDT</B>: press the faucet button next to each one. Coffer&apos;s in-app <B>Testnet faucet</B> sends 10,000 test USDC, EURC or USDT, or 1 test WBTC, to your account. USDC and USDT are Stellar Testnet classic test assets, so the first time you also sign once to add them to your account (a trustline).</li>
      </UL>
      <p>Get test XLM first, because a new account needs XLM before it can hold the other test tokens. You can shield any of these test tokens into its private version:</p>
      <SupportedTokens />

      <H2>Unlock your private key</H2>
      <p>
        Your private balance is locked until you unlock it. Press <B>Unlock private balance</B>. Coffer asks your wallet to sign a short message, and turns that signature into your private-balance key on your device.
      </p>
      <UL>
        <li>Nothing is sent to the network and no fee is paid.</li>
        <li>With Varial Wallet you sign twice; with a test key or a passkey wallet it happens on its own.</li>
        <li>The same wallet always opens the same private balance, so you don&apos;t need to store this key separately.</li>
      </UL>

      <H2>Set up your private balance</H2>
      <p>The first time you <B>Shield</B>, Coffer first sets up your private balance. This is a one-time step:</p>
      <Steps
        items={[
          { title: "Start a shield", body: <>Press <B>New transaction</B>, choose <B>Shield</B>, and pick the token (XLM, USDC, EURC, WBTC or USDT).</> },
          { title: "Set up private balance", body: <>If your private balance for that token isn&apos;t set up yet, Coffer makes a proof in your browser and registers your account with Coffer&apos;s Testnet auditor (ID 0). This takes a few seconds, once per token.</> },
          { title: "Shield", body: <>Enter an amount and press <B>Shield</B>. The funds arrive in your <B>pending</B> balance.</> },
          { title: "Merge pending", body: <>Press <B>Merge pending</B> to move them into your <B>spendable</B> balance.</> },
        ]}
      />
      <p>Next, learn each wallet action in <A href="/docs/personal-wallet">Personal Confidential Wallet</A>, or create a shared account in <A href="/docs/confidential-safes">Creating a Confidential Safe</A>. A Safe needs no password: co-signers join with a one-click invite link.</p>
    </DocPage>
  );
}
