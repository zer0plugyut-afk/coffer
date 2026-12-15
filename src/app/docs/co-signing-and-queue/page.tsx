import { A, B, Callout, DocPage, H2, Steps, Table, UL } from "@/components/docs/doc-page";

export const metadata = { title: "Proposing, Co-Signing & Executing · Coffer (Wallet) Docs", description: "Propose a Safe transaction, review amounts, approve or reject, and execute once enough co-signers agree." };

export default function Page() {
  return (
    <DocPage slug="co-signing-and-queue">
      <p>Every Safe transaction goes through the same path: one co-signer proposes it, enough co-signers approve it, and then anyone can execute it on Stellar.</p>

      <H2>Propose a transaction</H2>
      <Steps
        items={[
          { title: "Open the Safe", body: "Open the co-signer invite link once. After that the Safe opens by itself in this browser. Only co-signers can propose." },
          { title: "Choose an action", body: <>Press <B>New transaction</B> and pick one: <B>Send privately</B>, <B>Shield</B>, <B>Unshield</B>, <B>Merge pending</B> or <B>Send publicly</B>. If the Safe&apos;s private balance isn&apos;t set up yet, the setup can be proposed here too.</> },
          { title: "Fill in the details", body: "Pick the token (cXLM, cUSDC, cEURC, cWBTC or cUSDT), then enter the recipient and amount where needed. Coffer makes any proof in your browser." },
          { title: "Propose", body: "Your approval is added right away, and the proposal appears in the queue." },
        ]}
      />
      <Table
        head={["Action", "What it does"]}
        rows={[
          ["Send privately", "Sends a private token (cXLM, cUSDC, cEURC, cWBTC or cUSDT) from the Safe's spendable private balance to a wallet or another Safe. The amount stays hidden."],
          ["Shield", "Moves one of the Safe's public tokens into its private balance (pending)."],
          ["Unshield", "Turns a spendable private token back into its public token in the Safe's public balance."],
          ["Merge pending", "Moves the Safe's pending funds into spendable."],
          ["Send publicly", "Sends a public token from the Safe to a Stellar account. Everyone can see the amount."],
        ]}
      />

      <H2>Queue, History and Activity</H2>
      <p>The Safe&apos;s <B>Transactions</B> page has three tabs:</p>
      <UL>
        <li><B>Queue</B>: proposals waiting for approvals. Each row shows the action, the amount if you unlocked the Safe, how many signatures it has (for example &quot;1/2 signed&quot;), and avatars of the co-signers with a check for each approval and a cross for each rejection.</li>
        <li><B>History</B>: proposals that were executed, rejected or expired, with a link to the transaction on Stellar.</li>
        <li><B>Activity</B>: what the Safe did on chain, such as setup, shields, merges, private payments and unshields.</li>
      </UL>
      <p>The Safe&apos;s Home page also shows a <B>Waiting for signatures</B> panel with the latest items in the queue.</p>

      <H2>Preview amounts before approving</H2>
      <p>
        The amount of a private proposal is sealed so only someone with the Safe&apos;s keys can read it. Open the Safe with its invite link on the Transactions page, and the queue shows the decrypted amount of each proposal. Without unlocking, the amount shows as hidden.
      </p>

      <H2>Approve or reject</H2>
      <UL>
        <li><B>Approve</B>: your wallet signs the proposal. With Varial Wallet, this is a signature on the authorization entry; nothing is sent to the network yet. Your check mark appears on the row.</li>
        <li><B>Reject</B>: your wallet signs a short rejection message. The proposal closes as rejected once so many co-signers have rejected it that it can no longer reach the threshold.</li>
      </UL>

      <H2>Execute</H2>
      <p>
        When the proposal has at least <B>M</B> approvals, an <B>Execute</B> button appears. Any co-signer can press it. Coffer submits the transaction with the collected signatures, and the Safe&apos;s contract checks them on chain before anything moves. The co-signer who executes pays the small Testnet fee.
      </p>

      <H2>Expiry and stale proposals</H2>
      <UL>
        <li>Approvals are valid for about 24 hours. After that the proposal expires and must be proposed again.</li>
        <li>A private proposal includes a proof based on the Safe&apos;s balance at the time. If the Safe&apos;s private balance changes before it is executed, the proof no longer fits and execution fails. Reject it and propose again.</li>
      </UL>
      <Callout tone="tip">Private actions on the same Safe run one at a time. Execute one proposal before proposing the next private action, so its proof still matches.</Callout>
      <p>See also: <A href="/docs/confidential-safes">Creating a Confidential Safe</A>.</p>
    </DocPage>
  );
}
