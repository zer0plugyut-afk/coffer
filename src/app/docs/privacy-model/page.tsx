import { A, B, Callout, DocPage, H2, Table, UL } from "@/components/docs/doc-page";

export const metadata = { title: "How Privacy Works · Coffer (Wallet) Docs", description: "Commitments, in-browser proofs, pending balances and Coffer's event indexer." };

export default function Page() {
  return (
    <DocPage slug="privacy-model">
      <p>This page explains, in plain terms, how Coffer keeps amounts private while Stellar still checks that every payment is valid.</p>

      <H2>Balances as commitments</H2>
      <p>
        A confidential token doesn&apos;t store your balance as a number. Coffer has 5 of them: cXLM, cUSDC, cEURC, cWBTC and cUSDT, and each keeps its own balances. It stores a <B>Pedersen commitment</B>: a scrambled form of the amount, mixed with a secret value. A commitment hides the amount, but it can still be added and subtracted. So the contract can check that the money leaving one account equals the money arriving in another, without learning how much it is.
      </p>
      <p>Only someone with the account&apos;s private-balance key can open its commitments and read the amounts.</p>

      <H2>Proofs made in your browser</H2>
      <p>
        Each private action comes with a zero-knowledge proof, written in <B>Noir</B> and proved with <B>UltraHonk</B>. The proof shows that the action is valid: you own the balance, you have enough funds, and nothing is created from nothing. It reveals nothing about the amounts. Coffer makes these proofs on your device, usually in a few seconds. The shared <B>verifier</B> contract checks them on Stellar.
      </p>
      <Table
        head={["Action", "Needs a proof"]}
        rows={[
          ["Set up private balance", "Yes"],
          ["Send privately", "Yes"],
          ["Unshield", "Yes"],
          ["Share proof (sender or recipient)", "Yes"],
          ["Shield", "No, the amount is public"],
          ["Merge pending", "No"],
        ]}
      />

      <H2>Why addresses stay public</H2>
      <p>
        Stellar records which accounts take part in each transaction, and the confidential token records which account sent to which. Coffer hides <B>amounts and balances</B>, not who interacted with whom. Shields and unshields also show their amounts, because they move public tokens.
      </p>

      <H2>Why incoming transfers need Merge</H2>
      <p>
        Your private balance has a <B>spendable</B> part and a <B>pending</B> part. New funds, from shields and received payments, go to pending. A payment proof is built on your spendable balance. If incoming payments changed your spendable balance while you were preparing a payment, the proof would no longer match. Keeping new funds in pending avoids that. <B>Merge pending</B> moves them into spendable when you choose.
      </p>

      <H2>Keys</H2>
      <UL>
        <li><B>Personal wallet</B>: your private-balance key is derived from a signature by your wallet, bound to the token and your address, so each token has its own key. It never leaves your browser.</li>
        <li><B>Safe</B>: the Safe&apos;s private-balance key and auditor key are created in the creator&apos;s browser and locked with a random key made in the creator&apos;s browser. Co-signers get that key from the co-signer invite link, where it sits after the <B>#</B> and never reaches Coffer&apos;s server, and it is saved in their browser after one click.</li>
      </UL>

      <H2>Why Coffer runs a backend indexer</H2>
      <p>
        Stellar RPC only keeps about 7 days of event history. Coffer&apos;s backend copies confidential-token events into its own database, so activity, times and proofs can still be found later. Your browser reads chain data through Coffer&apos;s backend, never directly from Stellar RPC. The chain stays the source of truth.
      </p>
      <Callout tone="info">Shielded and private amounts are decrypted on your device. Coffer&apos;s servers never receive your private keys.</Callout>
      <p>See also: <A href="/docs/auditor-view">Auditor View</A>.</p>
    </DocPage>
  );
}
