import { A, B, Callout, DocPage, H2, H3, Table } from "@/components/docs/doc-page";

export const metadata = { title: "FAQ & Key Safety · Coffer (Wallet) Docs", description: "Backing up keys, browser test keys, passkey wallets vs. Varial Wallet, and Testnet scope." };

import type React from "react";

export default function Page() {
  return (
    <DocPage slug="faq">
      <H2>Keys and backups</H2>
      <H3>How do I back up my private balance?</H3>
      <p>For a personal wallet, your private-balance key comes from your wallet&apos;s signature. The same wallet always opens the same private balance. In <B>Settings</B>, unlock your private balance and press <B>Show private-balance key</B> to save a copy somewhere safe.</p>
      <H3>What if I lose the Safe invite link?</H3>
      <p>The invite link carries the key that opens the Safe&apos;s private keys, and Coffer can&apos;t recover it. Any co-signer who already opened the Safe can copy the link again in the Safe&apos;s <B>Settings</B>. If no co-signer has it any more, nobody can read the Safe&apos;s private balance or propose private transactions. Share the link only with people you trust.</p>
      <H3>Do co-signers need the invite link every time?</H3>
      <p>No. A co-signer opens the invite link once. Coffer saves the key in that browser, so the Safe opens by itself there afterwards. On a new browser or device, they open the invite link again.</p>
      <H3>Who can see my keys?</H3>
      <p>Your private keys stay in your browser. Coffer&apos;s servers only store the locked form of a Safe&apos;s keys.</p>

      <H2>Browser test key, passkey wallet or Varial Wallet</H2>
      <Table
        head={["", "Test key in this browser", "Passkey wallet", "Varial Wallet"]}
        rows={[
          ["Where the key lives", "Only in this browser", "Saved securely on this device, locked by your passkey", "In the Varial Wallet extension"],
          ["Opening it", "Opens straight away", "Unlock with Face ID, Touch ID or your device passkey", "Connect the extension"],
          ["Approving transactions", "Signed automatically", "Signed automatically while unlocked", "You approve each request in Varial Wallet"],
          ["Unlocking the private balance", "Automatic", "Automatic", "Sign a short message twice"],
          ["Backup", "Settings → Show test account key", "Settings → Back up recovery key", "Your Varial Wallet recovery phrase"],
        ]}
      />
      <p>If you forget a test key in Settings, it is removed from this browser and can&apos;t be restored unless you saved it.</p>
      <H3>What if my device can&apos;t fully protect the wallet with a passkey?</H3>
      <p>Coffer asks you to choose a short passcode instead. If your device made a passkey, you still confirm with it before entering the passcode. Keep the passcode somewhere safe, together with your recovery key.</p>
      <H3>How do I use my passkey wallet on another device?</H3>
      <p>Back up the recovery key, then on the other device open <B>Connect</B>, choose the passkey wallet, and pick <B>Import a recovery key</B>. You can lock the wallet at any time from the wallet menu.</p>

      <H2>Tokens</H2>
      <H3>Which tokens does Coffer support?</H3>
      <p>Coffer supports 5 tokens on Stellar Testnet. Each public token has a private version: XLM becomes cXLM, USDC becomes cUSDC, EURC becomes cEURC, WBTC becomes cWBTC, and USDT becomes cUSDT. Each token has its own private balance, so you choose the token for every shield, unshield, merge or private payment.</p>
      <H3>How do I get test tokens?</H3>
      <p>Open <B>Add funds</B>, or the faucet on the Assets page. Test XLM comes from Stellar Testnet Friendbot. Test USDC and USDT are Stellar Testnet classic test assets (the faucet adds them to your account first, one signature), and test EURC and WBTC are Coffer&apos;s own test tokens. All come from Coffer&apos;s Testnet faucet. Get test XLM first.</p>

      <H2>Using Coffer</H2>
      <H3>Why can&apos;t I send to someone?</H3>
      <p>The recipient must have set up a private balance for that token first. Ask them to shield that token once in Coffer.</p>
      <H3>Why is my received money not spendable?</H3>
      <p>Incoming funds arrive in <B>pending</B> for that token. Open <B>Merge pending</B>, pick the token, and merge to make them spendable.</p>
      <H3>Why did a Safe proposal fail to execute?</H3>
      <p>Approvals expire after about 24 hours. Also, if the Safe&apos;s private balance changed after the proposal was made, its proof no longer fits. Reject it and propose again.</p>
      <H3>Who pays fees?</H3>
      <p>The account that signs and submits a transaction pays a small Testnet fee in XLM. For a Safe, that is the co-signer who presses <B>Execute</B>.</p>

      <H2>Testnet scope</H2>
      <Callout tone="info">Coffer runs on Stellar Testnet. Test tokens have no value. Use Varial Wallet on the Testnet network.</Callout>
      <p>See the contract addresses in <A href="/docs/testnet-contracts">Stellar Testnet Contracts &amp; Tokens</A>.</p>
    </DocPage>
  );
}
