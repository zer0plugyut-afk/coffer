# Coffer (Wallet)

Coffer (Wallet) is a confidential wallet for Stellar Testnet. It has six parts: a confidential personal wallet; a confidential M-of-N Safe with co-signers; private RFQ swaps with an auto-quoting market maker; native Stellar Earn on [Blend](https://www.blend.capital) and [DeFindex](https://www.defindex.io), where private cXLM deposits are batched directly into Stellar Testnet yield contracts; private Borrow on Blend Testnet v2.1 and [XOXNO Lending](https://xoxno.com), where encrypted cUSDC or cXLM collateral backs private loans; and an auditor view with selective disclosure. It is built on OpenZeppelin's Stellar confidential tokens: cXLM, cUSDC, cUSDT, cEURC and cWBTC, plus Circle Testnet cUSDC for borrowing. Balances, payment amounts, swap amounts, Earn positions and loan amounts stay encrypted, while the Stellar network still checks every private action with a zero-knowledge proof made in the browser.

Coffer runs on **Stellar Testnet only**. All tokens are test tokens with no value.

- **Live app:** https://coffer.up.railway.app
- **Docs:** https://coffer.up.railway.app/docs

## Contents

- [For Judges: Where to Look](#for-judges-where-to-look)
- [Overview](#overview)
- [Features](#features)
- [Earn (Blend & DeFindex on Stellar Testnet)](#earn-blend--defindex-on-stellar-testnet)
- [Borrow (Blend v2.1 & XOXNO Lending on Stellar Testnet)](#borrow-blend-v21--xoxno-lending-on-stellar-testnet)
- [How privacy works](#how-privacy-works)
- [Names in the app and on chain](#names-in-the-app-and-on-chain)
- [Architecture](#architecture)
- [Deployed contracts and tokens (Stellar Testnet)](#deployed-contracts-and-tokens-stellar-testnet)
- [Earn and Borrow contracts (Stellar Testnet)](#earn-and-borrow-contracts-stellar-testnet)
- [Smart contracts](#smart-contracts)
- [Getting started locally](#getting-started-locally)
- [Deploying on Railway](#deploying-on-railway)
- [Project structure](#project-structure)
- [Docs](#docs)
- [Tech stack](#tech-stack)
- [Credits](#credits)

## For Judges: Where to Look

| Area | What to look at |
|---|---|
| **Live app** | [coffer.up.railway.app](https://coffer.up.railway.app). Open [the wallet](https://coffer.up.railway.app/app) and pick **Test key in this browser** or **Create wallet with passkey**, then use the testnet faucet in **Add funds**. No extension is needed. |
| **Confidential wallet and shielding** | Shield public XLM / USDC into private `cXLM` / `cUSDC`, merge pending funds, send privately and unshield. Balances are Pedersen commitments proven in the browser. UI: [`src/components/app/views.tsx`](src/components/app/views.tsx) and [`src/components/app/token-ui.tsx`](src/components/app/token-ui.tsx). Engine and proving: [`src/lib/client/engine.ts`](src/lib/client/engine.ts). |
| **Passkey wallet** | Create and unlock a Stellar wallet with Face ID, Touch ID or a device passkey: [`src/lib/client/passkey-wallet.ts`](src/lib/client/passkey-wallet.ts), [`src/lib/client/passkey-crypto.ts`](src/lib/client/passkey-crypto.ts) and [`src/components/app/passkey.tsx`](src/components/app/passkey.tsx). |
| **Confidential swaps** | Private RFQ swaps with an auto-quoting market maker, settled atomically by the Coffer Swap contract. Try [Swap](https://coffer.up.railway.app/app/wallet/swap). Contract: [`contracts/coffer-swap/src/lib.rs`](contracts/coffer-swap/src/lib.rs) and its [tests](contracts/coffer-swap/src/test.rs). Client: [`src/lib/client/swap.ts`](src/lib/client/swap.ts), [`src/lib/swap-core.ts`](src/lib/swap-core.ts), UI [`src/components/app/swap.tsx`](src/components/app/swap.tsx), maker bot [`scripts/maker-bot.mjs`](scripts/maker-bot.mjs). |
| **Earn (Blend & DeFindex)** | Private `cXLM` deposits batched into Blend Testnet v2.1 or the DeFindex XLM vault, paid back as private `cBLEND` / `cDFX` shares. Try [Earn](https://coffer.up.railway.app/app/wallet/earn). Code: [`src/lib/earn-core.ts`](src/lib/earn-core.ts), [`src/lib/client/earn.ts`](src/lib/client/earn.ts), [`src/lib/server`](src/lib/server), UI [`src/components/app/earn.tsx`](src/components/app/earn.tsx), batcher [`scripts/earn-worker.mjs`](scripts/earn-worker.mjs). Details: [Earn](#earn-blend--defindex-on-stellar-testnet). |
| **Lending & borrowing (Blend & XOXNO)** | Private loans against encrypted `cXLM` or Circle Testnet `cUSDC` collateral on Blend Testnet v2.1 (Blend Testnet USDC) or XOXNO Lending (Circle Testnet USDC), with live LTV, health factor and liquidation price. Try [Borrow](https://coffer.up.railway.app/app/wallet/borrow). Code: [`src/lib/borrow-core.ts`](src/lib/borrow-core.ts), [`src/lib/client/borrow.ts`](src/lib/client/borrow.ts), UI [`src/components/app/borrow.tsx`](src/components/app/borrow.tsx), batcher [`scripts/borrow-worker.mjs`](scripts/borrow-worker.mjs). Details: [Borrow](#borrow-blend-v21--xoxno-lending-on-stellar-testnet). |
| **Confidential M-of-N Safe** | Shared Safe with co-signers, a signature queue and private balances. Create one at [Create a Safe](https://coffer.up.railway.app/app/new). Contract: [`contracts/coffer-safe/src/lib.rs`](contracts/coffer-safe/src/lib.rs) and its [tests](contracts/coffer-safe/src/test.rs). Client: [`src/lib/client/safe.ts`](src/lib/client/safe.ts), [`src/lib/safe-core.ts`](src/lib/safe-core.ts), UI [`src/components/app/safe-ui.tsx`](src/components/app/safe-ui.tsx). |
| **Auditor view and selective disclosure** | Read-only viewing links and single-payment proofs, in [Auditor & Proofs](https://coffer.up.railway.app/app/wallet/auditor). Code: [`src/lib/client/auditor.ts`](src/lib/client/auditor.ts), [`src/lib/client/viewing.ts`](src/lib/client/viewing.ts), [`src/lib/client/disclosure.ts`](src/lib/client/disclosure.ts), viewing page [`src/app/view/[address]/page.tsx`](src/app/view/[address]/page.tsx). |
| **Deployed contracts** | All Stellar Testnet addresses: [Deployed contracts and tokens](#deployed-contracts-and-tokens-stellar-testnet) and [Earn and Borrow contracts](#earn-and-borrow-contracts-stellar-testnet), from [`src/lib/deployment.json`](src/lib/deployment.json). |
| **Docs** | [coffer.up.railway.app/docs](https://coffer.up.railway.app/docs). |

Screenshots below are from the live app on Stellar Testnet, using a test wallet that shielded XLM and USDC, settled a confidential swap, deposited into Blend Earn and opened a private Blend loan.

| Landing page | Wallet assets |
|---|---|
| ![Coffer landing page](docs/screenshots/landing-hero.png) | ![Assets with shielded balances](docs/screenshots/assets.png) |

| Earn on the landing page | Lending & borrowing on the landing page |
|---|---|
| ![Earn section](docs/screenshots/landing-earn.png) | ![Lending and borrowing section](docs/screenshots/landing-borrow.png) |

| Confidential swap, settled | Earn position on Blend |
|---|---|
| ![Settled confidential swap](docs/screenshots/swap.png) | ![Earn position](docs/screenshots/earn.png) |

| Active private loan | Auditor & Proofs |
|---|---|
| ![Active private loan details](docs/screenshots/borrow.png) | ![Auditor and proofs](docs/screenshots/auditor.png) |

![Landing page footer](docs/screenshots/landing-footer.png)

## Overview

Coffer gives two ways to hold private funds on Stellar Testnet:

| | Personal confidential wallet | Confidential Safe |
| --- | --- | --- |
| Who controls it | One wallet | M of N co-signers must approve |
| Address | Stellar account (`G…`) | Soroban contract (`C…`) |
| Private balance | One per token, readable only with the wallet's private-balance key | One per token, readable by co-signers who opened the invite link |
| Auditor | Coffer's Testnet auditor (ID 0) | The Safe's own auditor ID |

The two work together. A personal wallet can shield funds straight into a Safe, any wallet can send privately to a Safe, and Safes can send privately to wallets or to other Safes.

You sign in with the Varial Wallet browser extension (set to Testnet), with a passkey wallet that Coffer creates and keeps encrypted in your browser, or with a test key that Coffer creates and keeps only in your browser.

## Features

### Personal confidential wallet

Each token has a public balance, which anyone can see, and a private balance (cXLM, cUSDC, cEURC, cWBTC, cUSDT or Circle Testnet cUSDC), which is encrypted. Circle Testnet cUSDC is the Borrow token: it wraps official Circle Testnet USDC, and the Assets page marks it with a **Borrow** badge. The Shield, Unshield, Send privately and Merge pending pickers in the personal wallet include it. The private balance has two parts:

| Part | What it holds | What you can do with it |
| --- | --- | --- |
| Spendable | Funds you have merged | Send privately or unshield |
| Pending | Funds you shielded, and private payments you received | Merge them to make them spendable |

| Action | What it does |
| --- | --- |
| **Shield** | Moves a public token into its private balance. The amount is public. It arrives in pending. The first shield of a token also sets up the private balance for that token. |
| **Move to spendable** (Merge pending) | Adds everything in pending to spendable. |
| **Private Send** (Send privately) | Sends a private token to another Coffer wallet or a Safe. The amount is hidden on chain and arrives in the recipient's pending balance. The recipient must have set up a private balance for that token. |
| **Unshield** | Turns a spendable private token back into its public token in your own account. The amount becomes public. |
| **Send publicly** | Sends a public token to a Stellar account. The amount is public. |

Other wallet features:

- **Private / Public switch** at the top of the app chooses which balances the Home and Assets pages show.
- **Hide and reveal amounts.** Private amounts are blurred until you reveal them with the eye button, or with Reveal all.
- **Transactions** lists setup, shields, merges, private payments, unshields, and Borrow actions (opening a loan, collateral top-ups, repayments and loan payouts) with their venue. Private payment amounts are decrypted on your device. Times are shown in the viewer's own time zone.
- **Address book** saves names for addresses you use often.
- **Settings** lets you back up a test key or a passkey wallet's recovery key, or show your private-balance key.
- **Passkey wallet.** Create a Stellar wallet in the browser and unlock it with Face ID, Touch ID or a device passkey, or import an existing secret key into one. Wallets can be locked from the wallet menu and removed from Settings.

### Confidential Safe

A Confidential Safe is a Soroban smart account with its own `C…` address and a private balance for each of the 5 tokens. It stores its co-signers (N) and how many approvals are needed (M).

- **M-of-N approval.** A Safe can have 2 to 10 co-signers. The default is 2 of 3. 1 of N and N of N are also possible.
- **Creating a Safe.** From Your Accounts & Safes, press Create a Safe. Your wallet becomes the first co-signer. Name the Safe, add co-signer `G…` addresses, pick the number of approvals, then review and create. There is no password.
  1. The Safe contract is deployed with its name, co-signers and threshold.
  2. Coffer registers a new auditor ID for the Safe in its auditor registry.
  3. The browser makes the proof for setting up the Safe's private cXLM balance. For cUSDC, cEURC, cWBTC and cUSDT, a co-signer proposes the setup the first time the token is used.
  4. The setup goes into the Safe's queue with the creator's signature on it.
- **Proposals and queue.** Only co-signers can propose. A proposal can be Send privately, Shield, Unshield, Merge pending, Send publicly, a private-balance setup, or a co-signer change. The proposer's approval is added right away. The Safe's Transactions page has three tabs: Queue (waiting proposals, with "1/2 signed" counts and approval marks), History (executed, rejected or expired proposals) and Activity (on-chain actions).
- **Sealed previews.** The amount of a private proposal is sealed so only someone with the Safe's keys can read it. Co-signers who opened the Safe with its invite link see the decrypted amount in the queue.
- **Co-signing.** Approve signs the Safe's authorization entry. Reject signs a short rejection message; the proposal closes as rejected once it can no longer reach the threshold.
- **Executing.** When a proposal has at least M approvals, any co-signer can press Execute. The Safe contract checks the signatures on chain. The co-signer who executes pays the small Testnet fee.
- **Expiry.** Approvals are valid for about 24 hours. A private proposal's proof is tied to the Safe's balance at the time, so if the balance changes before execution, the proposal must be rejected and proposed again. Private actions on the same Safe run one at a time.
- **Co-signer invite links (`#key=`).** The Safe's private-balance key and auditor key are created in the creator's browser and locked with a random key. Only the locked form is saved on Coffer's server. The invite link carries the unlocking key after the `#`, which browsers never send to a server. A co-signer opens the link once; Coffer saves the key in that browser and removes it from the address bar. Anyone with the link can view the Safe's balances, but only registered co-signers can approve or execute.
- **Changing co-signers and threshold.** In the Safe's Settings, press **Change co-signers**. Add or remove co-signers and change how many approvals are needed, for example from 2 of 2 to 4 of 5, then press Propose change. The change goes into the queue as a `owners` proposal, and the current co-signers approve it under the current rule. Executing it calls the Safe contract's `update_owners(owners, threshold)`, which needs the Safe's own M-of-N authorization. New co-signers use the same Safe key, so send them the existing co-signer invite link (the change screen has a Copy co-signer invite link button). Removed co-signers can no longer approve.
- **Adding funds to a Safe.** Send public tokens to the Safe's `C…` address, shown with a QR code, or use Shield privately to shield a token from your wallet into the Safe.
- **Opening an existing Safe.** Use Add an existing Safe with its `C…` address, then open the co-signer invite link to read its private balance.

### Auditor and selective disclosure

- **Auditor keys.** Personal wallets use Coffer's Testnet auditor (ID 0). Each Safe has its own auditor ID and auditor key, kept with the Safe's keys, so every co-signer who opened the Safe with the invite link can read its private transfers and balances.
- **Read-only viewing links (`/view/[address]`).** An auditor or viewing link shows live private balances for all 5 tokens (spendable and pending) and the private transaction history: shields, private payments sent and received, merges and unshields, with amounts, the other party, local times and transaction links. The link carries only read-only viewing keys, after the `#`, never a spending key. The viewer can never move funds or approve anything. The link is not a snapshot: it also shows later activity.
- **Manual auditor key.** At the bottom of Auditor & Proofs, Enter an auditor key manually lets an auditor enter an auditor ID and key. Coffer checks the key against the public key stored for that ID in the auditor registry, then lists the private transfers and unshields bound to that auditor.
- **Payment proofs (`/proof/[id]`).** Share proof on a private payment makes a one-time zero-knowledge proof in the browser (`disclose_sender` for the sender, `disclose_recipient` for the recipient) and a one-click link that shows the amount of that one payment only. The sender can make a sender proof and the recipient a recipient proof; Coffer picks the right one. The receipt page checks the proof against the transaction on Stellar Testnet and shows **Verified on Stellar Testnet** or **Invalid or tampered**, plus the amount, who proved it, the sender, recipient, time and a Stellar Expert link. Nobody needs a wallet to open it. The proof can also be downloaded as JSON. Auditor & Proofs has a Verify a proof link box for links you were sent, and the Share proof window can answer a request code.

### Portfolio and prices

- **Portfolio value card** on the Home and Assets pages of the personal wallet and each Safe, in USD. It follows the Private / Public switch. The public total is always shown. The private total and the combined total show once the private balance is unlocked, and stay blurred until revealed. Each total shows its 24-hour change.
- **Asset rows** show the USD price, the USD value of the holding, a 24-hour change label (green up, red down) and a small 7-day price line. Private tokens use the price of the public token behind them.
- **Prices** come from `GET /api/prices`. Coffer's server fetches them from CoinGecko and caches them for about 60 seconds.

### Per-token menu

Each token row ends with a three-dot button that opens a menu for that token:

| View | Menu actions |
| --- | --- |
| Public | Shield, Send privately, Send publicly |
| Private | Send privately, Shield, Unshield |

The token is already picked when the action opens. If the private balance for that token isn't set up yet, the setup step comes first. In a Safe, the menu proposes the action.

### Confidential swap

Trade one private token for another (any pair of the 5) with a market maker, request-for-quote style. Swap is in the personal wallet's sidebar at `/app/wallet/swap`.

| Step | Who | What happens |
| --- | --- | --- |
| Post a request | Taker | Picks the token to sell, the token to get, the amount, the least they'll accept and how long the request stays open. A live market price from `/api/prices` is shown next to the asking price. |
| Quote or decline | Market maker | Reads the request on the **Maker desk** tab and sends a quote (amount and how long it's good for), or declines. The quote carries the maker's private payment, made in the maker's browser. |
| Accept or cancel | Taker | The taker's browser opens the maker's payment, checks it covers the minimum, makes the taker's payment and signs. Or the taker cancels. |
| Settle | Market maker | The maker's browser checks the taker's payment and submits the settlement. Both payments land in one transaction. |

Each swap shows a timeline: Posted, Quoted, Accepted, Settling, Settled (with the transaction link), or Declined, Cancelled or Expired. Requests and quotes expire on their own. My swaps and the Maker desk are paginated, 8 rows per page.

**Who can read amounts.** The taker's browser seals the amount and minimum to each market maker's viewing public key on the sell token, plus a copy to the taker's own key. The maker seals the quoted amount back to the taker's viewing key on the buy token, plus a copy for itself. Sealing uses the confidential token's own scheme (ephemeral key `R = r·H`, shared secret `ecdh(r, PVK)`, the token's amount mask), so only the matching viewing key opens it. Coffer's server stores only sealed copies, the token pair, the accounts and the times. Before signing, each side opens the payment it receives as its recipient and checks the decrypted amount against the payment's amount commitment.

**Market makers** are set with `COFFER_MAKER_ADDRESSES`. A maker account needs a private balance on all 5 tokens.

**Market maker bot.** `scripts/maker-bot.mjs` runs on the Coffer server as its own process (started from `src/instrumentation.ts`, log lines start with `[maker]`), so swaps need no manual review. It uses the maker key in `COFFER_MAKER_SECRET` and:

| Step | What the bot does |
| --- | --- |
| Watch | Polls `/api/swaps` every 1.5 seconds for new requests shared with it. |
| Read | Opens the sealed amount and minimum with the maker's viewing key on the sell token. |
| Quote | Prices the request at the live `/api/prices` rate, raised to the taker's minimum when that is within 5% of the rate (otherwise it declines), makes the payment proof and posts the quote. Quotes arrive in about 3 to 5 seconds and are good for 10 minutes. |
| Settle | As soon as the taker accepts, opens the taker's leg, checks it covers the request, and settles both legs in one transaction. |
| Re-quote | When its balance changes (a settlement, merge or top-up makes open payment proofs stale) or a quote is about to run out, it quotes again. |
| Top up | Once a minute, for tokens with no open quote: merges incoming funds, and when a private balance falls below 30% of its target (5,000 XLM, 50,000 USDC / USDT / EURC, 2 WBTC) it tops up from the Testnet faucets (Friendbot XLM through a throwaway account merged into the maker, test USDC / USDT from the operator float, EURC / WBTC minted by the operator) and shields the funds. |

Test it on the live app with `node scripts/e2e-maker-bot.mjs [baseUrl] [sell] [buy] [amount]`: the test taker posts a request, and the script times the quote and the settlement.

### Merge amounts

Merge rows in the activity and on the read-only viewing page show the amount moved, for example "Moved 5.00 cXLM to spendable". A merge folds everything in pending into spendable, so the amount is rebuilt from the shields and private payments received since the previous merge. If part of that history can't be read, the row shows no amount rather than a wrong one.

### Testnet faucet

The faucet in Add funds and on the Assets page gives test tokens in one click:

| Token | Source | Amount |
| --- | --- | --- |
| XLM | Stellar Testnet Friendbot | 10,000 test XLM, once per new account |
| USDC | Stellar Testnet USDC, paid from Coffer's operator float | 10,000 test USDC |
| EURC | Coffer's operator mints | 10,000 test EURC |
| USDT | Stellar Testnet USDT, paid from Coffer's operator float | 10,000 test USDT |
| WBTC | Coffer's operator mints | 1 test WBTC |

Get test XLM first, because a new account needs XLM before it can hold the other test tokens. USDC and USDT are classic Stellar Testnet assets (`USDC:GDXABUSRHP4YA5CELHLNJQ4M3TX2BSJ6PEMDFCG2RA4PQLAQLRMFFQAN` and `USDT:GDXABUSRHP4YA5CELHLNJQ4M3TX2BSJ6PEMDFCG2RA4PQLAQLRMFFQAN`), so the faucet first asks the wallet to add a trustline (one signature).

## Earn (Blend & DeFindex on Stellar Testnet)

Earn yield on private `cXLM` natively on Stellar Testnet. Earn is in the personal wallet's sidebar at `/app/wallet/earn`. Coffer supports two live Stellar Testnet venues and pools deposits into batches per venue so each person's amount stays private and only batch totals touch the pool or vault:

- **[Blend](https://www.blend.capital) Testnet v2.1 Pool** — [`CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q`](https://stellar.expert/explorer/testnet/contract/CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q). This is Blend's official v2.1 testnet pool, and it is the live pool Coffer Earn supplies. On Dec 28, 2026 the Earn batcher moved its existing XLM position (about 11,963 XLM) from the old Testnet V2 pool to this pool. Existing `cBLEND` shares keep their XLM value: they stay priced in the old pool's bToken unit, and that price grows with the v2.1 pool's b_rate.
- **[DeFindex](https://www.defindex.io) XLM Yield Vault** — [`CCLV4H7WTLJQ7ATLHBBQV2WW3OINF3FOY5XZ7VPHZO7NH3D2ZS4GFSF6`](https://stellar.expert/explorer/testnet/contract/CCLV4H7WTLJQ7ATLHBBQV2WW3OINF3FOY5XZ7VPHZO7NH3D2ZS4GFSF6)

| Step | Who | What happens |
| --- | --- | --- |
| Shield XLM | You | Claim test XLM from Friendbot, shield it into private `cXLM`, and merge to spendable. |
| Deposit | You | Pick Blend or DeFindex and send private `cXLM` to the Earn batcher (`MIN_DEPOSIT = 1 cXLM`). |
| Batched & Unwrapped | Batcher | Groups deposits per venue and unwraps only the batch total back to native XLM on Stellar Testnet. |
| In vault | Batcher | Supplies native XLM directly into Blend Testnet v2.1 (`submit`) or deposits into DeFindex XLM Vault (`deposit`), mints matching `cBLEND` (Blend) or `cDFX` (DeFindex) shares, and sends each depositor their part privately. |

Withdrawals run the reverse natively on Stellar Testnet: send private `cBLEND` or `cDFX` shares to the batcher for the venue you deposited into, then **Batched**, **Out of vault** (withdraws native XLM directly from Blend or DeFindex), and **Back in wallet** (wraps XLM into `cXLM` and sends each user their part privately).

The Earn UI displays live Stellar protocol TVLs and 90-day TVL history from DefiLlama, live XLM USD pricing, and real on-chain Testnet pool/vault TVLs, APRs, and share prices via Coffer's cached `/api/earn` backend endpoint.

| Contract / Account | Stellar Testnet Address |
| --- | --- |
| Blend Testnet v2.1 Pool | [`CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q`](https://stellar.expert/explorer/testnet/contract/CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q) |
| DeFindex XLM Vault | [`CCLV4H7WTLJQ7ATLHBBQV2WW3OINF3FOY5XZ7VPHZO7NH3D2ZS4GFSF6`](https://stellar.expert/explorer/testnet/contract/CCLV4H7WTLJQ7ATLHBBQV2WW3OINF3FOY5XZ7VPHZO7NH3D2ZS4GFSF6) |
| DeFindex Blend XLM Strategy | [`CDVLOSPJPQOTB6ZCWO5VSGTOLGMKTXSFWYTUP572GTPNOWX4F76X3HPM`](https://stellar.expert/explorer/testnet/contract/CDVLOSPJPQOTB6ZCWO5VSGTOLGMKTXSFWYTUP572GTPNOWX4F76X3HPM) |
| Earn batcher (Stellar) | [`GBVHCN2DZKZJHQOX4YWM2OLLB7MIWYB4O3U3NORXSSV3WV2X37KS3B3S`](https://stellar.expert/explorer/testnet/account/GBVHCN2DZKZJHQOX4YWM2OLLB7MIWYB4O3U3NORXSSV3WV2X37KS3B3S) |
| cXLM (private XLM) | [`CBR6SD575V3RXUXHEV6WRJLYHX6COT62DZVZO73D5GMQEZ7J72O726TN`](https://stellar.expert/explorer/testnet/contract/CBR6SD575V3RXUXHEV6WRJLYHX6COT62DZVZO73D5GMQEZ7J72O726TN) |
| cBLEND shares (Blend) | [`CA5R5O6ZOFJYNZXX2SUAMDHVQHP7RNKRXC4FZUS6LOLJPVYIG5GQ22HI`](https://stellar.expert/explorer/testnet/contract/CA5R5O6ZOFJYNZXX2SUAMDHVQHP7RNKRXC4FZUS6LOLJPVYIG5GQ22HI) |
| cDFX shares (DeFindex) | [`CDEGOJ63W3NVMDHIFHK5MJNOUZQBBZLPZDP4U4DE7MVG62MKGMFMXAVC`](https://stellar.expert/explorer/testnet/contract/CDEGOJ63W3NVMDHIFHK5MJNOUZQBBZLPZDP4U4DE7MVG62MKGMFMXAVC) |


## Borrow (Blend v2.1 & XOXNO Lending on Stellar Testnet)

Borrow privately against encrypted collateral on Stellar Testnet. Borrow is in the personal wallet's sidebar at `/app/wallet/borrow`. You post private `cUSDC` or `cXLM` as collateral and borrow the other asset. The borrowed tokens arrive shielded in your private wallet. Coffer settles collateral and loans through a shared pooled vault (the Borrow batcher), so the public Stellar ledger never links your wallet to your own collateral, debt, LTV or liquidation price.

- **[Blend](https://www.blend.capital) Testnet v2.1 Pool** — [`CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q`](https://stellar.expert/explorer/testnet/contract/CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q). This is Blend's official v2.1 testnet pool, and it is the live pool Coffer Borrow uses for Blend loans.

**Which USDC each venue uses.** Blend's v2.1 pool lists Blend's own Testnet USDC (`USDC:GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56`), not Circle's Testnet USDC. So Blend Borrow uses Blend Testnet USDC, wrapped as its own confidential `cUSDC`, and XOXNO Lending keeps using Circle Testnet USDC. The Borrow screen labels the USDC with its venue. For Blend USDC, the shield window adds the trustline and claims 25 Blend Testnet USDC once every 24 hours per account from Coffer's faucet (`POST /api/borrow/faucet`, paid from Coffer's operator float), because Blend's own faucet skips USDC for accounts that already claimed it. Blend loans opened before the switch stay on the earlier Blend Testnet V2b pool ([`CAPBMXIQTICKWFPWFDJWMAKBXBPJZUKLNONQH3MLPLLBKQ643CYN5PRW`](https://stellar.expert/explorer/testnet/contract/CAPBMXIQTICKWFPWFDJWMAKBXBPJZUKLNONQH3MLPLLBKQ643CYN5PRW)) with Circle Testnet USDC, so they can still be topped up and repaid.
- **[XOXNO Lending](https://xoxno.com) Testnet (Spoke 2)** — [`CBSGF6QOQAMPFBEVSYPEQHSZRIHJ6RCGUPCRDMUX36DEKRWFAO2PZB5A`](https://stellar.expert/explorer/testnet/contract/CBSGF6QOQAMPFBEVSYPEQHSZRIHJ6RCGUPCRDMUX36DEKRWFAO2PZB5A)

Each venue card shows live Stellar TVL and 90-day TVL history from DefiLlama, live Testnet borrow and supply APRs, utilization, available liquidity and max LTV, read through Coffer's cached `/api/borrow` endpoint.

**Open a private loan (guided flow):**

| Step | What you do |
| --- | --- |
| 1. Shield collateral | Claim test XLM from Friendbot. For USDC, Blend Borrow uses Blend Testnet USDC (trustline plus Coffe's Blend USDC faucet in the shield window) and XOXNO Lending uses Circle Testnet USDC from [Circle's faucet](https://faucet.circle.com) (after adding the Circle trustline). Then shield it into private `cXLM` or `cUSDC`. |
| 2. Pick a venue and pair | Choose Blend Testnet v2.1 or XOXNO Lending, the collateral asset (`cUSDC` or `cXLM`) and the borrow asset. |
| 3. Review safety and borrow | Enter the collateral and borrow amounts, or pick a borrow target (25% safe, 50% balanced, 70% higher, Max safe). The loan safety preview shows your live LTV, health factor, estimated borrow APR and exact liquidation price before you sign. |
| 4. Settlement | You send the encrypted collateral to the pooled vault. The Borrow batcher (`scripts/borrow-worker.mjs`) checks the transfer, supplies the collateral and borrows on the venue, then shields the borrowed tokens and sends them to your private balance. |

- **LTV, Health Factor and Liquidation Price.** LTV is the borrowed value divided by the collateral value. Coffer caps new loans below each venue's maximum so every loan starts healthy. A health factor above 1.5 is healthy; below 1.0 the loan can be liquidated. The liquidation price is the XLM price in USD where the health factor reaches 1.0: a `cUSDC` collateral / `cXLM` debt loan is at risk if XLM rises above it, and a `cXLM` collateral / `cUSDC` debt loan is at risk if XLM falls below it.
- **Settlement progress.** Click a loan in Your private loans to open its details, with a 3-step progress view: **1. Encrypted collateral sent**, **2. Batching & venue execution** on the venue, and **3. Encrypted `cUSDC` / `cXLM` loan delivered to your balance**. Each finished step links to its transaction on Stellar Explorer. The loan details also show an event log of the loan's opens, top-ups and repayments.
- **Encrypted collateral top-ups.** Press **Top up** on an active loan to send more encrypted collateral. Coffer previews the new, lower LTV, the higher health factor and the safer liquidation price before you confirm.
- **Repayments.** Press **Repay** to send encrypted `cXLM` or `cUSDC` back to the vault, as a partial repayment or in full. Repaying in full returns your locked collateral to your private wallet.
- **Transactions and Assets.** Borrow actions appear in Transactions (Borrow, top-up, repay and loan payout rows with their venue). On the Assets page, Circle Testnet cUSDC (public and private) is listed with a **Borrow** badge and its pending balance, and Merge pending opens on the token that has funds waiting, Circle Testnet cUSDC included. If the borrowed token's private balance isn't set up yet, Borrow offers to set it up so the loan can be delivered.
- **How it works** button on the Borrow page explains the flow in a window, so the page starts with the loan form.

| Contract / Account | Stellar Testnet Address |
| --- | --- |
| Blend Testnet v2.1 Pool | [`CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q`](https://stellar.expert/explorer/testnet/contract/CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q) |
| Blend v2.1 Oracle | [`CAZOKR2Y5E2OSWSIBRVZMJ47RUTQPIGVWSAQ2UISGAVC46XKPGDG5PKI`](https://stellar.expert/explorer/testnet/contract/CAZOKR2Y5E2OSWSIBRVZMJ47RUTQPIGVWSAQ2UISGAVC46XKPGDG5PKI) |
| XOXNO Lending Controller | [`CCXRWJ6SIU2WPFEGLFGJVITPL57QAYIMIO6OAM2NBGNDQSSCK2FFV3F3`](https://stellar.expert/explorer/testnet/contract/CCXRWJ6SIU2WPFEGLFGJVITPL57QAYIMIO6OAM2NBGNDQSSCK2FFV3F3) |
| XOXNO Lending Pool (Spoke 2) | [`CBSGF6QOQAMPFBEVSYPEQHSZRIHJ6RCGUPCRDMUX36DEKRWFAO2PZB5A`](https://stellar.expert/explorer/testnet/contract/CBSGF6QOQAMPFBEVSYPEQHSZRIHJ6RCGUPCRDMUX36DEKRWFAO2PZB5A) |
| XOXNO Lending Oracle | [`CBMARXSYE56NPDLX42TTICM5GS5XQCYRD5VMCJME624TS6C2S53VETYU`](https://stellar.expert/explorer/testnet/contract/CBMARXSYE56NPDLX42TTICM5GS5XQCYRD5VMCJME624TS6C2S53VETYU) |
| Circle Testnet USDC (Stellar Asset Contract) | [`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`](https://stellar.expert/explorer/testnet/contract/CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA) |
| Circle Testnet cUSDC wrapper (XOXNO Lending) | [`CCVDSKSVD7Q6K4HSOHXJPSDKNR6G4X2II7ZLVKATEIKL7JVHBM4LGQK3`](https://stellar.expert/explorer/testnet/contract/CCVDSKSVD7Q6K4HSOHXJPSDKNR6G4X2II7ZLVKATEIKL7JVHBM4LGQK3) |
| Blend Testnet USDC (Stellar Asset Contract, Blend Borrow) | [`CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU`](https://stellar.expert/explorer/testnet/contract/CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU) |
| Blend Testnet cUSDC wrapper (Blend Borrow) | [`CAJUCY5Z2N6W7C4SNFQ2BWPU52WMNVKUHEXMMPOA76JRU67VX67VBWNC`](https://stellar.expert/explorer/testnet/contract/CAJUCY5Z2N6W7C4SNFQ2BWPU52WMNVKUHEXMMPOA76JRU67VX67VBWNC) |
| cXLM | [`CBR6SD575V3RXUXHEV6WRJLYHX6COT62DZVZO73D5GMQEZ7J72O726TN`](https://stellar.expert/explorer/testnet/contract/CBR6SD575V3RXUXHEV6WRJLYHX6COT62DZVZO73D5GMQEZ7J72O726TN) |
| Borrow batcher (pooled vault) | [`GBVHCN2DZKZJHQOX4YWM2OLLB7MIWYB4O3U3NORXSSV3WV2X37KS3B3S`](https://stellar.expert/explorer/testnet/account/GBVHCN2DZKZJHQOX4YWM2OLLB7MIWYB4O3U3NORXSSV3WV2X37KS3B3S) |

## How privacy works

A confidential token stores each balance as a Pedersen commitment: a scrambled form of the amount mixed with a secret value. Only someone with the account's private-balance key can open its commitments and read the amounts.

| On Stellar | Who can see it |
| --- | --- |
| Addresses of the sender and recipient | Everyone |
| That a private payment, shield, merge or unshield happened, and when | Everyone |
| Amounts of shields and unshields (they move public tokens) | Everyone |
| Amounts of private payments | The sender, the recipient, and their auditors |
| Private balances | The owner (for a Safe: its co-signers with the invite link) and the account's auditor |

- **Proofs in the browser.** Private actions come with a zero-knowledge proof written in Noir and proved with UltraHonk. It shows that the action is valid without revealing amounts. Coffer makes these proofs on your device.

| Action | Needs a proof |
| --- | --- |
| Set up private balance | Yes |
| Send privately | Yes |
| Unshield | Yes |
| Share proof | Yes |
| Shield | No, the amount is public |
| Merge pending | No |

- **Keys.** A personal wallet's private-balance key comes from a signature by the wallet, bound to the token and address, and never leaves the browser. A Safe's keys are locked in the creator's browser, and co-signers unlock them with the invite link. Coffer's server only stores the locked form.
- **Indexer.** Stellar RPC keeps only about 7 days of event history, so Coffer's backend copies confidential-token events into its own SQLite database.

## Names in the app and on chain

Coffer uses plain names in the app. Each one matches a call on the OpenZeppelin stellar-confidential token contracts (version 0.8.0):

| In Coffer | Contract call |
| --- | --- |
| Shield | `deposit` |
| Unshield | `withdraw` |
| Private Send (Send privately) | `confidential_transfer` |
| Move to spendable (Merge pending) | `merge` |

### Passkey wallet

The Connect dialog offers **Create wallet with passkey** next to Varial Wallet and the browser test key. It is a normal Stellar `G…` account, so it works with every Coffer feature: the faucet, fees, the confidential key derived from a SEP-53 signature, Shield, Send, Unshield, Swap, Earn, Borrow and Safe co-signing.

- **Create.** Coffer generates a Stellar keypair (`Keypair.random()`) and registers a discoverable WebAuthn passkey with `userVerification: "required"`, requesting the `prf` extension with a fixed app-scoped salt (SHA-256 of `coffer.passkey.wallet.v1`). If creation reports PRF enabled but returns no output, Coffer asks for one assertion with `prf.eval`.
- **PRF mode.** The 32-byte PRF output is passed through HKDF-SHA256 (random 16-byte salt, info `coffer-passkey-aes-gcm`) to an AES-256-GCM key, which encrypts the `S…` secret with a fresh 12-byte IV. The additional data binds the ciphertext to the public key and mode.
- **Passcode fallback.** If the authenticator does not support PRF, or WebAuthn is unavailable, Coffer asks for a passcode of at least 6 characters and derives the AES-256-GCM key with PBKDF2-SHA256 (600,000 iterations, random 16-byte salt). When a passkey was registered, unlocking still requires that passkey assertion before the passcode is accepted.
- **Storage.** Only the encrypted vault (`credentialId`, `publicKey`, `salt`, `iv`, `ciphertext`, `mode`) is written to `localStorage` under `coffer:passkey`. The decrypted secret is kept in memory for the session and wiped on lock or disconnect. Unlike the test key, the derived confidential keys of a passkey wallet are cached in `sessionStorage`, not `localStorage`. After a reload the wallet starts locked and is not restored silently.
- **Backup and recovery.** The recovery key can be shown right after creation, from **Back up key** in the wallet menu, or in Settings. An existing `S…` secret can be imported into a passkey-locked wallet. Replacing or removing the saved wallet asks for confirmation.
- **Code.** `src/lib/client/passkey-crypto.ts` (crypto, storage, WebAuthn), `src/lib/client/passkey-wallet.ts` (flows and the `passkey` signer) and `src/components/app/passkey.tsx` (dialog steps). Crypto tests: `node --experimental-strip-types scripts/test-passkey.mjs`.

## Architecture

| Part | What it does |
| --- | --- |
| **Frontend** | Next.js 16 (App Router) and React 19. The browser makes zero-knowledge proofs with bb.js (Barretenberg), served from `public/vendor/bb`. The browser never calls Stellar RPC directly; it uses Coffer's `/api/rpc`. |
| **Server and indexer** | Next.js API routes on Node.js. A SQLite database (`coffer.sqlite`, via Node's built-in `node:sqlite`) stores indexed confidential-token events, the token list, Safe records and proposals, and saved proofs. It lives in `/data` when a volume is mounted, otherwise in `.data`. |
| **Chain** | Soroban contracts on Stellar Testnet: OpenZeppelin confidential tokens, verifier, factory and auditor registry, plus Coffer's Safe and Swap contracts. The chain is the source of truth. |
| **Contracts** | `contracts/coffer-safe` (M-of-N smart account), `contracts/coffer-swap` (swap settler) and `contracts/coffer-test-token` (mintable SEP-41 test token), plus the Stellar Testnet Blend, DeFindex and XOXNO Lending contracts used by Earn and Borrow. |

### API routes

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/health` | GET | Server status, latest Testnet ledger and indexer stats. |
| `/api/rpc` | POST | Stellar RPC gateway for the browser. Only the RPC methods a wallet needs are allowed. |
| `/api/tx/simulate` | POST | Simulates a Soroban transaction. |
| `/api/tx/submit` | POST | Submits a signed transaction and waits up to about 40 seconds for it to land. |
| `/api/account/[address]` | GET | Public balances, private-balance setup state for each token, and indexed confidential activity for one account or Safe. |
| `/api/activity` | GET | Closing time of each indexed transaction, for showing times in the viewer's time zone. |
| `/api/tokens` | GET | Confidential tokens Coffer supports, each checked live on Testnet. |
| `/api/prices` | GET | USD prices, 24-hour change and 7-day sparkline for the 5 tokens, cached about 60 seconds. |
| `/api/faucet` | POST | Test XLM from Friendbot; Stellar Testnet USDC and USDT from Coffer's operator float (409 with `needsTrustline` until the account trusts the asset); or test EURC and WBTC minted by Coffer's operator. |
| `/api/safes` | GET | Safes on record; `?owner=G…` lists the Safes that account co-signs. |
| `/api/safes` | POST | Records a newly deployed Safe, checks it on chain and registers its auditor ID. |
| `/api/safes/[address]` | GET | One Safe's record (including the locked key vault) and its live on-chain co-signers and threshold. |
| `/api/safes/[address]/proposals` | GET | The Safe's proposals. |
| `/api/safes/[address]/proposals` | POST | A co-signer proposes a prepared Safe call and signs it. |
| `/api/safes/[address]/proposals/[id]` | POST | Approve, reject, or record the execution of one proposal. |
| `/api/swaps` | GET | Swap settings (settler contract, market makers) and, with `?address=G…`, that account's swaps and, for a market maker, the requests shared with it. Amounts are sealed. |
| `/api/swaps` | POST | Posts a swap request with sealed amounts, signed by the taker. |
| `/api/swaps/[id]` | GET | One swap with its timeline. |
| `/api/swaps/[id]` | POST | `quote` or `decline` (maker), `cancel` or `accept` (taker), and `settle` (maker submits the signed settlement). |
| `/api/earn` | GET | Earn vault stats and history, recent batch totals and, with `?address=G…`, that account's Earn requests with their progress. Amounts are sealed. |
| `/api/earn` | POST | Registers a private payment to the Earn batcher as a deposit or withdrawal, signed by the account. |
| `/api/earn/faucet` | POST | 100 test USDC (Stellar Testnet USDC) from Coffer's operator, once an hour per account. |
| `/api/borrow` | GET | Borrow venue stats (Blend v2.1 and XOXNO Lending reserves, APRs, LTV limits, DefiLlama TVL history) and, with `?address=G…`, that account's loans with their events and progress. Amounts are sealed. |
| `/api/borrow/open` | POST | Records a new loan after the account's private collateral transfer to the Borrow batcher, signed by the account. |
| `/api/borrow/topup` | POST | Records an encrypted collateral top-up for a loan. |
| `/api/borrow/repay` | POST | Records an encrypted loan repayment (partial or full). |
| `/api/proofs` | POST | Saves a payment proof and returns its `/proof/…` link. |
| `/api/proofs/[id]` | GET | One stored proof with its transaction details. |

### App pages

| Route | Page |
| --- | --- |
| `/` | Landing page |
| `/app` | Your Accounts & Safes |
| `/app/new` | New transaction |
| `/app/wallet/[tab]` | Personal wallet (Home, Assets, Transactions, Swap, Earn, Borrow, Address book, Auditor & Proofs, Settings) |
| `/app/safe/[address]/[tab]` | A Confidential Safe |
| `/view/[address]` | Read-only auditor viewing page |
| `/proof/[id]` | Payment proof receipt |
| `/docs` and `/docs/[topic]` | Docs |

## Deployed contracts and tokens (Stellar Testnet)

All addresses are in [`src/lib/deployment.json`](src/lib/deployment.json).

| Contract | Address |
| --- | --- |
| Proof verifier | `CAN45PFA5CVUCU3JB77IE2JNWNTRCDWMRNG55U452L3N2IOCAGOLTUVQ` |
| Confidential token factory | `CAWPCXMW47UET5Z4N5T44PRDGAY6CZVP2O2JDEBL7YWEUHJGQ2BR4L6R` |
| Coffer Swap (settler) | `CCZJOPQTMEOTCJVK5CJOOFZ5TNIPRY6ABMSOX6ALM37MRSVTUGDC6E3P` |
| Auditor registry (ConfidentialAuditor) | `CA66EEXV4LCEHSDBUO3YQSGFL3XBIQWKZ6DSAVQE5O2I5YQ5KISTNKZ2` |
| Registry manager (operator) | `GB3V4JMDPMP54I65RDDH2UINOBUYQDV7HR4V4HEENZ7TA3V2LDFCZANZ` |
| Coffer Safe code hash (WASM) | `a67de1ccfd503772c590ee6df8d2250d58e5c91e3b093da2bd256f0c2f7ea5bd` |
| Test token code hash (WASM) | `27822a6672f802012abe757bace2f33b619df1c8531994abeebfdbaf8ea59444` |

| Public token | Public token address | Private token | Private token address |
| --- | --- | --- | --- |
| XLM (Stellar Asset Contract) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | cXLM | `CBR6SD575V3RXUXHEV6WRJLYHX6COT62DZVZO73D5GMQEZ7J72O726TN` |
| Stellar Testnet USDC (Stellar Asset Contract) | `CAUCAPON6T6IQXLTBPRFAOZY2G2TX7IXG4DXL36IDPDIH5I7WMSVP6GK` | cUSDC | `CCZSS76R3KT3DFA7HX37L3UUMKVCB6OP4QPLVYPRVQNYVFGXU36MIDWE` |
| Test EURC | `CDOAGQRYOADRKZMBCQUUIM5VNR5ZUJDTHMUWLNXHU7GNKDQSE5VE2KHA` | cEURC | `CAGEJSYJFBHKULUY4GL3M5LKT26LNA2KYGKFSQ32CJOPAD6EN6EJFWA7` |
| Test WBTC | `CA5JD5N3FNXYTXOGABBQMMZUSSGXOJDUUMZYBDVJQV6267CDJY3LVAWT` | cWBTC | `CDHFZO3WIUYPKBZMH3M2SKYGQQ3MQIPDRL5L7XJ64PB7GZRN3WBCULXU` |
| Stellar Testnet USDT (Stellar Asset Contract) | `CDBFKWNMTBKYBXII3IJMOAB56W2ZHGT6QMWUUIVHY7GO3NBBJHBH4U7P` | cUSDT | `CCFLVQ5MTQLPK4VPGMV6LBPLRXD5BGTQAXCQEWJLMS765KR6BJCHTOAG` |
| Circle Testnet USDC (Stellar Asset Contract) | `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` | Circle Testnet cUSDC (Borrow) | `CCVDSKSVD7Q6K4HSOHXJPSDKNR6G4X2II7ZLVKATEIKL7JVHBM4LGQK3` |

Circle Testnet cUSDC wraps official Circle Testnet USDC (issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`) and is used as Borrow collateral and for borrowed USDC payouts.

Every Coffer Safe is its own contract deployed from the Coffer Safe code above. There is no separate Safe factory.

## Earn and Borrow contracts (Stellar Testnet)

Earn and Borrow run entirely on Stellar Testnet. Addresses are in [`src/lib/deployment.json`](src/lib/deployment.json) under `earn` and `borrow`.

| Contract / Account | Used by | Address |
| --- | --- | --- |
| Blend Testnet v2.1 Pool | Earn, Borrow | [`CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q`](https://stellar.expert/explorer/testnet/contract/CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q) |
| DeFindex XLM Vault | Earn | [`CCLV4H7WTLJQ7ATLHBBQV2WW3OINF3FOY5XZ7VPHZO7NH3D2ZS4GFSF6`](https://stellar.expert/explorer/testnet/contract/CCLV4H7WTLJQ7ATLHBBQV2WW3OINF3FOY5XZ7VPHZO7NH3D2ZS4GFSF6) |
| DeFindex Blend XLM Strategy | Earn | [`CDVLOSPJPQOTB6ZCWO5VSGTOLGMKTXSFWYTUP572GTPNOWX4F76X3HPM`](https://stellar.expert/explorer/testnet/contract/CDVLOSPJPQOTB6ZCWO5VSGTOLGMKTXSFWYTUP572GTPNOWX4F76X3HPM) |
| cBLEND shares | Earn | [`CA5R5O6ZOFJYNZXX2SUAMDHVQHP7RNKRXC4FZUS6LOLJPVYIG5GQ22HI`](https://stellar.expert/explorer/testnet/contract/CA5R5O6ZOFJYNZXX2SUAMDHVQHP7RNKRXC4FZUS6LOLJPVYIG5GQ22HI) |
| cDFX shares | Earn | [`CDEGOJ63W3NVMDHIFHK5MJNOUZQBBZLPZDP4U4DE7MVG62MKGMFMXAVC`](https://stellar.expert/explorer/testnet/contract/CDEGOJ63W3NVMDHIFHK5MJNOUZQBBZLPZDP4U4DE7MVG62MKGMFMXAVC) |
| Blend v2.1 Oracle | Borrow | [`CAZOKR2Y5E2OSWSIBRVZMJ47RUTQPIGVWSAQ2UISGAVC46XKPGDG5PKI`](https://stellar.expert/explorer/testnet/contract/CAZOKR2Y5E2OSWSIBRVZMJ47RUTQPIGVWSAQ2UISGAVC46XKPGDG5PKI) |
| Blend Testnet V2b Pool | Legacy Blend loans only | [`CAPBMXIQTICKWFPWFDJWMAKBXBPJZUKLNONQH3MLPLLBKQ643CYN5PRW`](https://stellar.expert/explorer/testnet/contract/CAPBMXIQTICKWFPWFDJWMAKBXBPJZUKLNONQH3MLPLLBKQ643CYN5PRW) |
| XOXNO Lending Controller | Borrow | [`CCXRWJ6SIU2WPFEGLFGJVITPL57QAYIMIO6OAM2NBGNDQSSCK2FFV3F3`](https://stellar.expert/explorer/testnet/contract/CCXRWJ6SIU2WPFEGLFGJVITPL57QAYIMIO6OAM2NBGNDQSSCK2FFV3F3) |
| XOXNO Lending Pool (Spoke 2) | Borrow | [`CBSGF6QOQAMPFBEVSYPEQHSZRIHJ6RCGUPCRDMUX36DEKRWFAO2PZB5A`](https://stellar.expert/explorer/testnet/contract/CBSGF6QOQAMPFBEVSYPEQHSZRIHJ6RCGUPCRDMUX36DEKRWFAO2PZB5A) |
| Circle Testnet cUSDC wrapper | Borrow | [`CCVDSKSVD7Q6K4HSOHXJPSDKNR6G4X2II7ZLVKATEIKL7JVHBM4LGQK3`](https://stellar.expert/explorer/testnet/contract/CCVDSKSVD7Q6K4HSOHXJPSDKNR6G4X2II7ZLVKATEIKL7JVHBM4LGQK3) |
| Earn and Borrow batcher (Stellar) | Earn, Borrow | [`GBVHCN2DZKZJHQOX4YWM2OLLB7MIWYB4O3U3NORXSSV3WV2X37KS3B3S`](https://stellar.expert/explorer/testnet/account/GBVHCN2DZKZJHQOX4YWM2OLLB7MIWYB4O3U3NORXSSV3WV2X37KS3B3S) |

## Smart contracts

Coffer's three contracts are Rust Soroban contracts using `soroban-sdk` 28, in the workspace under [`contracts/`](contracts).

### Coffer Safe (`contracts/coffer-safe`)

An M-of-N custom account. The network calls `__check_auth` whenever the Safe authorizes something, and it accepts only when at least the threshold of distinct listed co-signers signed, with signatures sorted by public key.

| Function | Purpose |
| --- | --- |
| `__constructor(name, owners, threshold)` | Sets the Safe's name, co-signers and threshold at deployment. |
| `name()` | Returns the Safe's name. |
| `owners()` | Returns the co-signer public keys. |
| `threshold()` | Returns how many approvals are needed. |
| `update_owners(owners, threshold)` | Replaces the co-signers and threshold. Needs the Safe's own M-of-N authorization. |

### Coffer Swap (`contracts/coffer-swap`)

Settles a confidential swap: the taker pays `token_a` to the maker and the maker pays `token_b` to the taker, as two `confidential_transfer` calls inside one `settle` call. Either both land or neither does.

| Function | Purpose |
| --- | --- |
| `settle(quote_id, expiry_ledger, taker, token_a, data_a, maker, token_b, data_b)` | Runs both transfers. The taker authorizes `(quote_id, expiry_ledger, token_a, maker, token_b, sha256(data_b))` plus their own transfer, and the maker authorizes `(quote_id, expiry_ledger, token_b, taker, token_a, sha256(data_a))` plus theirs, so each signature works only with the exact counterparty payment. |
| `is_settled(quote_id)` | True once a quote has settled. |

It rejects a quote that already settled (error 2), an expired quote (1), the same token on both sides (3), the same account on both sides (4) and a quote that ends more than 17,280 ledgers (about 24 hours) away (5). The replay guard lasts longer than any quote it accepts. Unit tests: `cargo test -p coffer-swap`.

### Coffer test token (`contracts/coffer-test-token`)

A SEP-41 test token. Coffer's operator is the admin and the only account that can mint, so the faucet can hand out test EURC and WBTC. No trustlines are needed. (USDC and USDT are classic Stellar Testnet assets, not this contract.)

| Function | Purpose |
| --- | --- |
| `__constructor(admin, name, symbol, decimals)` | Sets the admin and token details. |
| `admin()` | Returns the admin. |
| `mint(to, amount)` | Mints test tokens. Admin only. |
| `balance`, `transfer`, `transfer_from`, `approve`, `allowance`, `burn`, `burn_from` | Standard SEP-41 token calls. |
| `decimals`, `name`, `symbol` | Token metadata. |

Build the contracts with the Stellar CLI:

```bash
cd contracts
stellar contract build
```

Prebuilt WASM files are in `contracts/wasm/`.

## Getting started locally

Requires Node.js 22.13 or newer.

```bash
npm install
npm run dev        # copies the bb.js browser bundle, then starts next dev
npm run build      # production build
npm start          # serves the production build on $PORT (default 3000)
npm run typecheck  # TypeScript check
```

### Environment variables

All are optional for local development; defaults point at public Stellar Testnet endpoints.

| Variable | Purpose |
| --- | --- |
| `COFFER_OPERATOR_SECRET` | Secret key of Coffer's operator account, used by the server to pay faucet USDC and USDT from its Stellar Testnet float, mint faucet EURC and WBTC, and register Safe auditor IDs. Set it only as a server secret. |
| `COFFER_MAKER_ADDRESSES` | Market maker accounts for Swap: comma-separated `G…` addresses. Each needs a private balance on all 5 tokens. |
| `COFFER_MAKER_SECRET` | Secret key of the market maker the bot runs as (one of `COFFER_MAKER_ADDRESSES`). Server secret. Without it the bot stays off. |
| `COFFER_MAKER_FROM_LEDGER` | Ledger to start reading the maker's history from. |
| `COFFER_MAKER_BOT` / `COFFER_EARN_WORKER` / `COFFER_BORROW_WORKER` | Set to `off` to skip the maker bot, the Earn batcher or the Borrow batcher. |
| `COFFER_EARN_STELLAR_SECRET` | Secret key of the Earn batcher account on Stellar Testnet. Server secret. |
| `COFFER_DATA_DIR` | Folder for the SQLite database. Defaults to `/data` if it exists, otherwise `.data`. |
| `COINGECKO_API_KEY` | CoinGecko Pro API key for prices. Without it the public CoinGecko API is used. |
| `STELLAR_RPC_URL` | Stellar Testnet RPC URL. |
| `STELLAR_HORIZON_URL` | Stellar Testnet Horizon URL. |

The setup scripts `scripts/setup-testnet.mjs` and `scripts/deploy-test-tokens.mjs` also read `RPC_URL` and `SECRETS_FILE`. `scripts/e2e.mjs`, `scripts/e2e-safe.mjs` and `scripts/e2e-swap.mjs` run end-to-end checks on Testnet. `node scripts/e2e-swap.mjs [baseUrl]` runs a settled, a declined, a cancelled and an expired swap with two test wallets. `node scripts/e2e-earn.mjs [baseUrl]` runs a full Earn deposit and withdrawal with a test wallet. `scripts/setup-earn.mjs` sets up the Earn accounts and tokens once, and `scripts/setup-borrow.mjs` sets up the Borrow accounts and the Circle Testnet cUSDC wrapper once.

## Deploying on Railway

Coffer runs as a Node service on Railway.

1. Create a Railway service from this repository.
2. Mount a volume at `/data` so the SQLite database survives redeploys.
3. Set `COFFER_OPERATOR_SECRET`, `COFFER_MAKER_ADDRESSES`, `COFFER_MAKER_SECRET`, `COFFER_MAKER_FROM_LEDGER` and `COFFER_EARN_STELLAR_SECRET` (also used by the Borrow batcher), and optionally `COINGECKO_API_KEY`, as service variables.
4. Deploy with `railway up`.

[`railway.json`](railway.json) starts the server with Node directly and gives it 15 seconds to drain on shutdown:

```json
{
  "deploy": {
    "startCommand": "node node_modules/next/dist/bin/next start",
    "drainingSeconds": 15
  }
}
```

The Earn batcher (`scripts/earn-worker.mjs`), the Borrow batcher (`scripts/borrow-worker.mjs`) and the market maker bot (`scripts/maker-bot.mjs`, see Confidential swap) start from [`src/instrumentation.ts`](src/instrumentation.ts) when the server boots, each as its own Node process with the server's variables, and restart 30 seconds after a crash. Their log lines start with `[earn]`, `[borrow]` and `[maker]`. Set `COFFER_EARN_WORKER=off`, `COFFER_BORROW_WORKER=off` or `COFFER_MAKER_BOT=off` to skip one, for example when you run a worker separately.

## Project structure

```
coffer/
├── contracts/
│   ├── coffer-safe/            # M-of-N Safe smart account (Rust)
│   ├── coffer-swap/            # swap settler (Rust)
│   ├── coffer-test-token/      # SEP-41 mintable test token (Rust)
│   └── wasm/                   # prebuilt contract WASM
├── public/
│   ├── brand/                  # Blend, DeFindex and XOXNO logos
│   ├── tokens/                 # token logos
│   └── wallets/                # wallet marks
├── scripts/
│   ├── vendor-bb.mjs           # copies the bb.js browser bundle into public/vendor/bb
│   ├── setup-testnet.mjs       # Testnet setup
│   ├── deploy-test-tokens.mjs  # deploys the test tokens
│   ├── e2e.mjs                 # wallet end-to-end check
│   ├── e2e-safe.mjs            # Safe end-to-end check
│   ├── e2e-swap.mjs            # Swap end-to-end check
│   ├── setup-earn.mjs          # one-time Earn setup (accounts, Blend and DeFindex share tokens)
│   ├── earn-worker.mjs         # Earn batcher: batches cXLM into Blend and DeFindex, pays out cBLEND / cDFX
│   ├── e2e-earn.mjs            # Earn end-to-end check
│   ├── setup-borrow.mjs        # one-time Borrow setup (accounts, Circle Testnet cUSDC wrapper)
│   ├── borrow-worker.mjs       # Borrow batcher: pooled collateral, loans, top-ups, repayments and shielded payouts
│   ├── maker-bot.mjs           # market maker bot: auto-quotes and auto-settles swaps
│   └── e2e-maker-bot.mjs       # live test of the maker bot (timings)
├── src/
│   ├── app/
│   │   ├── api/                # server API routes
│   │   ├── app/                # accounts, wallet and Safe pages
│   │   ├── docs/               # docs pages
│   │   ├── proof/[id]/         # payment proof receipt
│   │   ├── view/[address]/     # read-only auditor view
│   │   └── page.tsx            # landing page
│   ├── components/             # UI components
│   └── lib/
│       ├── client/             # wallet engine, proving, Safes, signers, passkey wallet, viewing keys
│       ├── server/             # SQLite, indexer, chain access, Safes, proofs, prices, Earn, Borrow
│       ├── config.ts
│       ├── deployment.json     # Testnet addresses
│       ├── docs-nav.ts
│       ├── safe-core.ts
│       ├── swap-core.ts        # swap sealing, checks and signatures
│       ├── earn-core.ts        # Earn request types, steps and signatures
│       └── borrow-core.ts      # Borrow loan types, LTV / health factor / liquidation price math and signatures
├── package.json
└── railway.json
```

## Docs

The in-app docs are GitBook style, with one page per topic in the sidebar and Previous / Next links on each page:

| Page | Path |
| --- | --- |
| Overview | [`/docs`](https://coffer.up.railway.app/docs) |
| Quick Start | [`/docs/getting-started`](https://coffer.up.railway.app/docs/getting-started) |
| Personal Confidential Wallet | [`/docs/personal-wallet`](https://coffer.up.railway.app/docs/personal-wallet) |
| Confidential Swap | [`/docs/swap`](https://coffer.up.railway.app/docs/swap) |
| Earn | [`/docs/earn`](https://coffer.up.railway.app/docs/earn) |
| Private Borrow | [`/docs/borrow`](https://coffer.up.railway.app/docs/borrow) |
| Creating a Confidential Safe | [`/docs/confidential-safes`](https://coffer.up.railway.app/docs/confidential-safes) |
| Proposing, Co-Signing & Executing | [`/docs/co-signing-and-queue`](https://coffer.up.railway.app/docs/co-signing-and-queue) |
| Selective Disclosure Proofs | [`/docs/selective-disclosure`](https://coffer.up.railway.app/docs/selective-disclosure) |
| Auditor View | [`/docs/auditor-view`](https://coffer.up.railway.app/docs/auditor-view) |
| How Privacy Works | [`/docs/privacy-model`](https://coffer.up.railway.app/docs/privacy-model) |
| Stellar Testnet Contracts & Tokens | [`/docs/testnet-contracts`](https://coffer.up.railway.app/docs/testnet-contracts) |
| FAQ & Key Safety | [`/docs/faq`](https://coffer.up.railway.app/docs/faq) |

## Tech stack

| Area | Technology |
| --- | --- |
| App | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| UI | Radix UI (dialog, dropdown menu, select), Phosphor icons, TanStack Query, qrcode.react |
| Stellar | `@stellar/stellar-sdk`, Varial Wallet (`@stellar/varial-sdk`), WebAuthn passkeys, Soroban |
| Confidential tokens | OpenZeppelin stellar-confidential 0.8.0, `stellar-confidential-token-sdk`, bb.js (UltraHonk) |
| DeFi venues | Blend (Earn and Borrow), DeFindex (Earn), XOXNO Lending (Borrow), all on Stellar Testnet |
| Storage | SQLite (`node:sqlite`) |
| Contracts | Rust, `soroban-sdk` 28 |
| Hosting | Railway |

## Credits

- Confidential tokens, verifier, factory and auditor registry by OpenZeppelin (stellar-confidential).
- Zero-knowledge proving with Noir and Barretenberg (UltraHonk).
- Wallet signing with Varial Wallet.
- Prices from CoinGecko.
- Earn and Borrow venues: Blend, DeFindex and XOXNO Lending. TVL data from DefiLlama.
