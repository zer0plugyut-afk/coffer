import { A, B, Callout, DocPage, H2, Steps, Table, UL } from "@/components/docs/doc-page";

export const metadata = { title: "Selective Disclosure Proofs · Coffer (Wallet) Docs", description: "Share a one-click link that proves the amount of one private payment, checked automatically against Stellar Testnet." };

export default function Page() {
  return (
    <DocPage slug="selective-disclosure">
      <p>
        Sometimes you need to show someone what a private payment was worth: a buyer, an accountant, a co-signer of another Safe. A payment proof does that for <B>one</B> payment, without revealing your balance or any other payment. You share it as a <B>link</B>. Proofs work for private payments in any of the 5 tokens: <B>cXLM</B>, <B>cUSDC</B>, <B>cEURC</B>, <B>cWBTC</B> and <B>cUSDT</B>.
      </p>

      <H2>Share a proof as a link</H2>
      <Steps
        items={[
          { title: "Find the payment", body: <>Open <B>Transactions</B> (for a Safe, the <B>Activity</B> tab). Unlock the private balance or the Safe if needed.</> },
          { title: "Press Share proof", body: <>Press the proof button on the private payment row, then <B>Create link</B>. Your browser makes the proof in a few seconds.</> },
          { title: "Copy the link", body: <>Press <B>Copy link</B> and send it to whoever needs it, or press <B>Open receipt</B> to see it yourself.</> },
        ]}
      />
      <p>The link looks like <B>/proof/…</B>. Nobody needs a wallet or a Coffer account to open it.</p>

      <H2>What the person who opens the link sees</H2>
      <p>The receipt page checks the proof on its own, as soon as it opens. It compares the proof with the real transaction on Stellar Testnet and shows:</p>
      <UL>
        <li><B>Verifying proof…</B> while the check runs, then <B>Verified on Stellar Testnet</B> with a green check. If the proof was changed or doesn&apos;t match the payment, it shows <B>Invalid or tampered</B> in red instead.</li>
        <li>The <B>amount</B>, with the token logo and name, for example 250.00 cUSDC.</li>
        <li>Whether the <B>sender</B> or the <B>recipient</B> made the proof, the sender and recipient addresses, and a link to the transaction on Stellar Expert.</li>
        <li>The time of the transaction, in the viewer&apos;s own time zone.</li>
      </UL>
      <Callout tone="warn" title="Share the link only with people who should see the amount">Anyone who has the link can open it and see the amount of that one payment. They can&apos;t see your balance, your keys or any other payment.</Callout>

      <H2>Two kinds of proof</H2>
      <Table
        head={["Proof", "Who makes it", "What it shows"]}
        rows={[
          ["Sender proof", "The account that sent the private payment", "The amount, sender, recipient and transaction"],
          ["Recipient proof", "The account that received the private payment", "The amount, sender, recipient and transaction"],
        ]}
      />
      <p>Coffer picks the right kind for you, based on whether your account sent or received the payment. A co-signer can make a proof for a Safe&apos;s payment after unlocking the Safe.</p>

      <H2>Keep a copy of the proof (optional)</H2>
      <p>
        The receipt page and the Share proof window both have a small <B>Download JSON</B> button. It saves the proof as a file you can keep for your records. You don&apos;t need it to share, because the link already works on its own.
      </p>

      <H2>Verify a proof link you were sent</H2>
      <p>Normally you just open the <B>/proof/…</B> link you were sent, and the receipt page checks it for you. You can also open a proof link from inside Coffer:</p>
      <Steps
        items={[
          { title: "Open Auditor & Proofs", body: "In a wallet or a Safe." },
          { title: "Find Share a single payment proof", body: <>This section lists your recent private payments, each with its own <B>Share proof</B> button.</> },
          { title: "Paste the link", body: <>Under <B>Verify a proof link</B>, paste the <B>/proof/…</B> link or proof ID and open it. The receipt page checks the proof automatically against Stellar Testnet.</> },
        ]}
      />
      <UL>
        <li><B>Verified on Stellar Testnet</B> shows the amount, who proved it, the sender, the recipient, the token and the transaction.</li>
        <li><B>Invalid or tampered</B> means the proof doesn&apos;t match the payment on chain, or was changed.</li>
      </UL>
      <p>
        The Share proof window also has a <B>Someone sent me a request code instead</B> option, for answering a <B>request code</B> from someone who asked for a proof. A proof made for a request only works for that request.
      </p>
      <Callout tone="info">A proof reveals only that one payment. It doesn&apos;t give access to your keys, your balance, or your other payments.</Callout>
      <p>To read all payments for an auditor instead, see <A href="/docs/auditor-view">Auditor View</A>.</p>
    </DocPage>
  );
}
