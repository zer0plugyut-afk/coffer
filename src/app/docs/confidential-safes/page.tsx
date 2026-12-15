import { A, B, Callout, DocPage, H2, Steps, Table, UL } from "@/components/docs/doc-page";

export const metadata = { title: "Creating a Confidential Safe · Coffer (Wallet) Docs", description: "How M-of-N Safes work, picking co-signers and the threshold, and the Safe's own auditor." };

export default function Page() {
  return (
    <DocPage slug="confidential-safes">
      <p>A Confidential Safe is a shared account on Stellar with a private balance for each of the 5 tokens: cXLM, cUSDC, cEURC, cWBTC and cUSDT. A chosen number of co-signers must approve every transaction before it can go through.</p>

      <H2>How M-of-N Safes work</H2>
      <p>
        A Safe is a <B>Soroban smart account</B>: a contract on Stellar with its own <B>C…</B> address. When it is created, it stores its list of co-signers (<B>N</B>) and how many approvals are needed (<B>M</B>). Whenever the Safe does something, the network asks the Safe&apos;s contract to approve it. The contract checks that at least <B>M</B> different co-signers signed, and that each signature comes from a listed co-signer. If not, the transaction fails.
      </p>
      <Table
        head={["Setup", "Meaning"]}
        rows={[
          ["2 of 3", "Any two of the three co-signers can approve. No one can act alone. This is the default."],
          ["1 of N", "Any single co-signer can approve."],
          ["N of N", "Every co-signer must approve."],
        ]}
      />
      <p>A Safe can have from 2 to 10 co-signers.</p>

      <H2>Create a Safe</H2>
      <Steps
        items={[
          { title: "Open Create a Safe", body: <>From <B>Your Accounts &amp; Safes</B>, press <B>Create a Safe</B>. Your connected wallet becomes the first co-signer.</> },
          { title: "Name it and add co-signers", body: <>Give the Safe a name and enter each co-signer&apos;s <B>G…</B> address. Each field shows a live avatar for the address. You can add or remove co-signers, and pick saved contacts from your address book.</> },
          { title: "Choose approvals needed", body: <>Pick how many co-signers must approve, from 1 up to the number of co-signers.</> },
          { title: "Review and create", body: <>Check the name, co-signers and threshold, then press <B>Create Safe</B>. Your wallet signs the deployment. There is no password to choose: Coffer creates the Safe&apos;s key for you and keeps it in your browser.</> },
          { title: "Invite your co-signers", body: <>When the Safe is ready, press <B>Copy co-signer invite link</B> and send the link privately to each co-signer. You can copy it again later in the Safe&apos;s <B>Settings</B>.</> },
        ]}
      />

      <H2>What happens during creation</H2>
      <Steps
        items={[
          { title: "The Safe is created on Stellar Testnet", body: "The Safe contract is deployed with its name, co-signers and threshold." },
          { title: "The Safe gets its own auditor", body: "Coffer registers a new auditor ID for the Safe in its auditor registry." },
          { title: "The private balance setup is prepared", body: "Your browser makes the proof for setting up the Safe's private cXLM balance. For cUSDC, cEURC, cWBTC or cUSDT, a co-signer proposes the setup for that token the first time it is used." },
          { title: "Your approval is added", body: "The setup goes into the Safe's queue with your signature already on it. It runs once enough co-signers approve and someone executes it." },
        ]}
      />

      <H2>The Safe&apos;s own auditor</H2>
      <p>
        Personal wallets use Coffer&apos;s Testnet auditor (ID 0). Each Safe gets the next free auditor ID, and its own auditor key. That key is kept with the Safe&apos;s keys, so <B>every co-signer who opened the Safe with the invite link can read the Safe&apos;s private transfers and balances</B>, and nobody else can. The auditor can never move funds. See <A href="/docs/auditor-view">Auditor View</A>.
      </p>

      <H2>The co-signer invite link and keys</H2>
      <UL>
        <li>The Safe&apos;s private-balance key and auditor key are created in the creator&apos;s browser.</li>
        <li>They are locked with a random key that Coffer creates in the creator&apos;s browser. Only the locked form is saved by Coffer, so Coffer never sees the keys.</li>
        <li>The invite link carries that key after the <B>#</B> in the address. Browsers never send the part after <B>#</B> to a website, so the key never reaches Coffer&apos;s server.</li>
        <li>When a co-signer opens the invite link once, Coffer opens the Safe, saves the key in that co-signer&apos;s browser, and removes the key from the address bar. After that, the Safe opens by itself in that browser every time.</li>
        <li>Anyone with the link can view the Safe&apos;s balances, but only registered co-signers can approve or execute transactions.</li>
        <li>On a browser without the key and without the invite link, Coffer asks you to get the Safe invite link from a co-signer. Safes made before invite links can still be opened with their older Safe password from the same screen.</li>
      </UL>

      <H2>Changing co-signers later</H2>
      <p>After a Safe is created, its co-signers can still be changed. Open the Safe&apos;s <B>Settings</B> and press <B>Change co-signers</B> in the <B>Co-signers</B> section.</p>
      <UL>
        <li>Add co-signer addresses, remove co-signers, and change how many approvals are needed, for example from 2 of 2 to 4 of 5. A Safe can have up to 10 co-signers.</li>
        <li>Press <B>Propose change</B>. The change goes into the Safe&apos;s queue as <B>Change co-signers</B>, and the <B>current</B> co-signers approve it under the current rule.</li>
        <li>Once enough current co-signers approve and someone executes it, the new co-signers and threshold take effect on Stellar.</li>
        <li>New co-signers use the same Safe key, so send them the existing co-signer invite link. The <B>Copy co-signer invite link</B> button is shown in the change screen when you add someone.</li>
        <li>Removed co-signers can no longer approve for the Safe.</li>
      </UL>
      <p>A Safe&apos;s Home and Assets pages also show its <B>Portfolio value</B> in USD, and each token row has the three-dot menu for proposing Shield, Send privately, Send publicly or Unshield for that token.</p>

      <H2>Adding funds to a Safe</H2>
      <p>
        Open the Safe and choose <B>Add funds</B>. Pick the token, then send public XLM, USDC, EURC, WBTC or USDT from your wallet to the Safe&apos;s <B>C…</B> address, shown with a QR code. Once the Safe&apos;s private balance for that token is set up, you can also choose <B>Shield privately</B> to shield that token from your wallet straight into the Safe&apos;s private balance.
      </p>
      <Callout tone="info">Open a Safe someone else created from <B>Add an existing Safe</B> on the accounts page, using its <B>C…</B> address. To read its private balance, open the co-signer invite link.</Callout>
      <p>Next: <A href="/docs/co-signing-and-queue">Proposing, Co-Signing &amp; Executing</A>.</p>
    </DocPage>
  );
}
