import { A, B, Callout, DocPage, H2, Steps, Table, UL } from "@/components/docs/doc-page";

export const metadata = { title: "Auditor View · Coffer (Wallet) Docs", description: "Share a read-only viewing link so someone can see a Personal Wallet's or Safe's private balances and history without being able to move funds." };

export default function Page() {
  return (
    <DocPage slug="auditor-view">
      <p>Sometimes you want someone, such as an auditor, an accountant or a teammate, to see your private balances and private transaction history. In Coffer you do this with a <B>read-only viewing link</B>. It works for both <B>Personal Wallets</B> and <B>Safes</B>, and the person who opens it never needs a wallet.</p>

      <H2>Share a read-only viewing link</H2>
      <Steps
        items={[
          { title: "Open Auditor & Proofs", body: "In your Personal Wallet or in a Safe." },
          { title: "Copy the link", body: <>Under <B>Share read-only viewing access</B>, press <B>Copy read-only viewing link</B> for a Personal Wallet, or <B>Copy Safe auditor link</B> for a Safe. If your private balance is locked, Coffer asks you to unlock it first.</> },
          { title: "Send it", body: <>Send the link to the person who should see your balances. Press <B>Open preview</B> to see exactly what they will see.</> },
        ]}
      />
      <p>The link looks like <B>/view/&lt;address&gt;#v=…</B>.</p>

      <H2>What the viewer sees</H2>
      <p>The page opens the link and decrypts the account&apos;s data in the viewer&apos;s browser. It shows:</p>
      <UL>
        <li>The <B>live private balances</B> for all 5 tokens (cXLM, cUSDC, cEURC, cWBTC and cUSDT), each with its spendable and pending amount.</li>
        <li>The <B>private transaction history</B>: shields, private transfers sent and received, merges of pending balance into spendable, and unshields, with amounts, the other party, the time in the viewer&apos;s own time zone, and a link to each transaction.</li>
        <li>A <B>Read-only view — cannot move funds</B> label at the top.</li>
      </UL>
      <p>The link is not a snapshot. It keeps working for later activity, so if you make new private transfers, the same link shows their amounts and the updated balances the next time it is opened or refreshed.</p>

      <H2>Security</H2>
      <UL>
        <li>The link carries only <B>read-only viewing keys</B> (the viewing key, vk). It never carries a spending key.</li>
        <li>The keys sit in the <B>#</B> part of the link. Browsers never send that part to a server, so Coffer&apos;s server never sees the keys. The page removes it from the address bar once it has read it.</li>
        <li>The viewer can <B>never move funds</B>, approve transactions or change anything. Spending always needs the account&apos;s own wallet signature, or the Safe&apos;s co-signer approvals.</li>
      </UL>
      <Callout tone="warn" title="Share viewing links only with people you trust">Anyone who has the link can see that account&apos;s private balances and private history, including future private transfers.</Callout>

      <H2>Enter an auditor key manually (optional)</H2>
      <p>
        At the bottom of <B>Auditor &amp; Proofs</B> there is a collapsed toggle, <B>Enter an auditor key manually</B>. It is for auditors who were given an auditor ID and auditor key directly. Coffer checks that the key matches the public key stored for that ID in the <B>ConfidentialAuditor</B> registry, then lists the private transfers and unshields bound to that auditor across all 5 tokens. Personal wallets use Coffer&apos;s Testnet auditor, ID 0. Each Safe has its own auditor ID. A viewing link is simpler and also shows live balances, so use this only when you were given an auditor ID and key.
      </p>

      <H2>What a viewer can and cannot do</H2>
      <Table
        head={["Can", "Cannot"]}
        rows={[
          ["See live private balances for all 5 tokens", "Move funds or approve transactions"],
          ["See private transaction history, including future private transfers", "Change balances or proofs"],
          ["Open the link without a wallet", "See the account's spending key"],
        ]}
      />
      <p>See also: <A href="/docs/selective-disclosure">Selective Disclosure Proofs</A> and <A href="/docs/privacy-model">How Privacy Works</A>.</p>
    </DocPage>
  );
}
