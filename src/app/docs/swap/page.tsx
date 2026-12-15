import { A, B, Callout, Code, DocPage, H2, H3, Table, UL } from "@/components/docs/doc-page";

export const metadata = { title: "Confidential Swap · Coffer (Wallet) Docs", description: "Swap one private token for another with a market maker. Amounts stay private and both sides settle in one transaction." };

export default function Page() {
  return (
    <DocPage slug="swap">
      <p><B>Swap</B> lets you trade one private token for another, for example cUSDC for cXLM, with a market maker. You post a request, the market maker sends a quote, and once you accept, both payments land together in one Stellar transaction. The amounts stay private the whole way. Swap is in the sidebar of your personal wallet.</p>

      <Callout tone="info">Coffer runs its own market maker bot. It reads every request, quotes it at the live market price in a few seconds, and settles as soon as you accept. Nobody reviews requests by hand.</Callout>

      <H2>The steps</H2>
      <Table
        head={["Step", "Who", "What happens"]}
        rows={[
          ["1. Post a request", "You", "Pick the token you sell, the token you want, how much you sell, the least you'll accept, and how long the request stays open."],
          ["2. Quote or decline", "Market maker", "The maker reads your request and sends a quote (the amount they'll pay you and how long it's good for), or declines."],
          ["3. Accept or cancel", "You", "Coffer checks the maker's payment on your device. If it covers your minimum, you sign your side. You can cancel instead."],
          ["4. Settle", "Market maker", "The maker checks your payment and settles. Both payments land in one transaction, or neither does."],
        ]}
      />

      <H2>Status of a swap</H2>
      <p>Every swap shows a timeline in <B>My swaps</B> (and in the maker&apos;s desk), with the time of each step in your own time zone:</p>
      <UL>
        <li><B>Posted</B>: waiting for a quote.</li>
        <li><B>Quoted</B>: a quote is ready for you to accept or cancel.</li>
        <li><B>Accepted</B>: you signed your side, and the maker can settle.</li>
        <li><B>Settling</B>, then <B>Settled</B>: the settlement transaction is on its way, then confirmed, with a link to it.</li>
        <li><B>Declined</B>, <B>Cancelled</B> or <B>Expired</B>: the maker declined, you cancelled, or the request or quote ran out of time.</li>
      </UL>
      <p>If a settlement doesn&apos;t go through, for example because a balance changed in between, the swap goes back to <B>Quoted</B> and shows a note. You can accept again, or the maker can send a new quote.</p>

      <H2>Who can read the amounts</H2>
      <p>Only you and the market maker can read how much you sell, your minimum and the quoted amount. The public can&apos;t, and neither can Coffer&apos;s server.</p>
      <H3>Your request</H3>
      <p>Every account with a private balance on a token has a public <B>viewing key</B> for it. Before posting, your browser locks the amount and your minimum to the market maker&apos;s viewing key on the token you sell, and makes a second copy locked to your own key. Coffer&apos;s server stores only these locked copies, plus which tokens you want to swap and when the request ends. The maker opens their copy in their own browser to price it.</p>
      <H3>The quote</H3>
      <p>The maker&apos;s browser locks the quoted amount to your viewing key on the token you receive, with a copy for the maker. It also makes the maker&apos;s private payment to you right away and sends it with the quote.</p>
      <H3>Checks before signing</H3>
      <p>Each side opens the payment it is about to receive, as its recipient, and checks it before signing:</p>
      <UL>
        <li>When you accept, your browser opens the maker&apos;s payment, checks that the amount matches its hidden commitment, and checks that it covers your minimum. Only then does it make your payment and ask your wallet to sign.</li>
        <li>When the maker settles, their browser opens your payment the same way and checks it matches your request.</li>
      </UL>
      <p>On chain, the amounts stay hidden like any private send. The settlement shows the two accounts and the two tokens, but not the amounts.</p>

      <H2>Why both sides settle together</H2>
      <p>Coffer&apos;s swap contract runs both private payments inside one call, so either both land or neither does. Your signature only works together with the exact maker payment you checked, and the maker&apos;s signature only works with your exact payment. Each quote settles at most once, and a quote can&apos;t be used after its time runs out.</p>
      <Table
        head={["In Coffer", "On chain"]}
        rows={[
          ["Settle a swap", <Code key="s">settle</Code>],
          ["Each payment inside it", <Code key="t">confidential_transfer</Code>],
        ]}
      />
      <p>The contract address is listed on <A href="/docs/testnet-contracts">Testnet Contracts</A>.</p>

      <H2>Before you start</H2>
      <UL>
        <li>Set up your private balance for both tokens, and have enough <B>spendable</B> balance of the token you sell (merge pending funds first).</li>
        <li>Don&apos;t move the token you sell while a swap waits to settle. Moving it changes your balance and the settlement would fail.</li>
        <li>Requests stay open for 15 minutes to 24 hours. Quotes are good for 2 minutes to 1 hour.</li>
      </UL>

      <H2>For market makers</H2>
      <p>Market maker accounts are set by Coffer&apos;s operator. A maker account sees a <B>Maker desk</B> tab on the Swap page with every request shared with it. A maker needs a private balance on all five tokens, so requests can be locked to it and it can pay out any token.</p>
      <Callout>Swap runs on Stellar Testnet with test tokens.</Callout>
    </DocPage>
  );
}
