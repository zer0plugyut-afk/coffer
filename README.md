# Coffer (Wallet)

Coffer (Wallet) is a confidential wallet for Stellar Testnet. It has five parts: a confidential personal wallet; a confidential M-of-N Safe with co-signers; private RFQ swaps with an auto-quoting market maker; Earn on Morpho, where private USDC deposits go into a Morpho vault on Ethereum Sepolia through NEAR Intents (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents); and an auditor view with selective disclosure. It is built on OpenZeppelin's Stellar confidential tokens: cXLM, cUSDC and cUSDT (backed by [Tidepool](https://www.usetidepool.tech) (NEAR Intents testnet) USDC and USDT), cEURC and cWBTC. Balances, payment amounts, swap amounts and Earn positions stay encrypted, while the Stellar network still checks every private action with a zero-knowledge proof made in the browser.

Coffer runs on **Stellar Testnet only**. All tokens are test tokens with no value.

- **Live app:** https://coffer-production-3f30a51f.up.railway.app
- **Docs:** https://coffer-production-3f30a51f.up.railway.app/docs

## Contents

- [Overview](#overview)
- [Features](#features)
- [Earn](#earn)
- [How privacy works](#how-privacy-works)
- [Names in the app and on chain](#names-in-the-app-and-on-chain)
- [Architecture](#architecture)
- [Deployed contracts and tokens (Stellar Testnet)](#deployed-contracts-and-tokens-stellar-testnet)
- [Earn contracts (Ethereum Sepolia)](#earn-contracts-ethereum-sepolia)
- [Smart contracts](#smart-contracts)
- [Getting started locally](#getting-started-locally)
- [Deploying on Railway](#deploying-on-railway)
- [Project structure](#project-structure)
- [Docs](#docs)
- [Tech stack](#tech-stack)
- [Credits](#credits)

## Overview

Coffer gives two ways to hold private funds on Stellar Testnet:

| | Personal confidential wallet | Confidential Safe |
| --- | --- | --- |
| Who controls it | One wallet | M of N co-signers must approve |
| Address | Stellar account (`G…`) | Soroban contract (`C…`) |
| Private balance | One per token, readable only with the wallet's private-balance key | One per token, readable by co-signers who opened the invite link |
| Auditor | Coffer's Testnet auditor (ID 0) | The Safe's own auditor ID |

The two work together. A personal wallet can shield funds straight into a Safe, any wallet can send privately to a Safe, and Safes can send privately to wallets or to other Safes.

You sign in with the Varial Wallet browser extension (set to Testnet) or with a test key that Coffer creates and keeps only in your browser.

## Features

### Personal confidential wallet

Each token has a public balance, which anyone can see, and a private balance (cXLM, cUSDC, cEURC, cWBTC or cUSDT), which is encrypted. The private balance has two parts:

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
- **Transactions** lists setup, shields, merges, private payments and unshields. Private payment amounts are decrypted on your device. Times are shown in the viewer's own time zone.
- **Address book** saves names for addresses you use often.
- **Settings** lets you back up a test key or show your private-balance key.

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
- **Payment proofs (`/proof/[id]`).** Share proof on a private payment makes a proof in the browser and a one-click link that shows the amount of that one payment only. The sender can make a sender proof and the recipient a recipient proof; Coffer picks the right one. The receipt page checks the proof against the transaction on Stellar Testnet and shows **Verified on Stellar Testnet** or **Invalid or tampered**, plus the amount, who proved it, the sender, recipient, time and a Stellar Expert link. Nobody needs a wallet to open it. The proof can also be downloaded as JSON. Auditor & Proofs has a Verify a proof link box for links you were sent, and the Share proof window can answer a request code.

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
| Top up | Once a minute, for tokens with no open quote: merges incoming funds, and when a private balance falls below 30% of its target (5,000 XLM, 50,000 USDC / USDT / EURC, 2 WBTC) it tops up from the Testnet faucets (Friendbot XLM through a throwaway account merged into the maker, NEAR Intents testnet USDC / USDT (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents) from the operator float, EURC / WBTC minted by the operator) and shields the funds. |

Test it on the live app with `node scripts/e2e-maker-bot.mjs [baseUrl] [sell] [buy] [amount]`: the test taker posts a request, and the script times the quote and the settlement.

### Merge amounts

Merge rows in the activity and on the read-only viewing page show the amount moved, for example "Moved 5.00 cXLM to spendable". A merge folds everything in pending into spendable, so the amount is rebuilt from the shields and private payments received since the previous merge. If part of that history can't be read, the row shows no amount rather than a wrong one.

### Testnet faucet

The faucet in Add funds and on the Assets page gives test tokens in one click:

| Token | Source | Amount |
| --- | --- | --- |
| XLM | Stellar Testnet Friendbot | 10,000 test XLM, once per new account |
| USDC | NEAR Intents testnet USDC (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents), paid from Coffer's operator float | 10,000 test USDC |
| EURC | Coffer's operator mints | 10,000 test EURC |
| USDT | NEAR Intents testnet USDT, paid from Coffer's operator float | 10,000 test USDT |
| WBTC | Coffer's operator mints | 1 test WBTC |

Get test XLM first, because a new account needs XLM before it can hold the other test tokens. USDC and USDT are NEAR Intents testnet classic Stellar assets (`USDC:GDXABUSRHP4YA5CELHLNJQ4M3TX2BSJ6PEMDFCG2RA4PQLAQLRMFFQAN` and `USDT:GDXABUSRHP4YA5CELHLNJQ4M3TX2BSJ6PEMDFCG2RA4PQLAQLRMFFQAN`), the same ones NEAR Intents bridges to its USDC and USDT on Ethereum Sepolia, so the faucet first asks the wallet to add a trustline (one signature).

## Earn

Earn interest on private USDC. Earn is in the personal wallet's sidebar at `/app/wallet/earn`. Coffer pools deposits into the **Coffer Earn USDC** vault, a [Morpho](https://morpho.org) VaultV2 on Ethereum Sepolia that lends to a Morpho Blue market. Each person's amount stays private; only batch totals are public. The design follows Zama's confidential-vault batcher.

| Step | Who | What happens |
| --- | --- | --- |
| Get USDC | You | Add NEAR Intents testnet USDC (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents) to your account (trustline), then claim 100 test USDC from the Earn faucet (`/api/earn/faucet`, once an hour per account). |
| Make it private | You | Shield the USDC into Earn's private USDC (a confidential token made by Coffer's factory over NEAR Intents testnet USDC). |
| Deposit | You | Send private USDC to the Earn batcher (`confidential_transfer`) and sign a request with a copy of the amount locked to your own viewing key. |
| Batched | Batcher | Decrypts the payment it received, checks it came from you and adds it to the next batch. |
| Unwrapped | Batcher | Withdraws the batch total from the private USDC (`withdraw`). |
| Routing | Batcher | Routes the unwrapped batch through NEAR Intents from Stellar USDC to USDC on Ethereum Sepolia (about 60 seconds, about 0.26% fee). |
| In vault | Batcher | Deposits the Sepolia USDC into the Morpho vault, mints the matching EARN shares, wraps them as cEARN and sends each person their part privately. |

Withdrawals run the other way: send cEARN shares to the batcher, then **Batched**, **Out of vault** (the batcher redeems the vault shares, repaying part of the test borrow first when the market lacks free USDC), **Bridging** (Sepolia USDC routed back to Stellar USDC through NEAR Intents) and **Back in wallet** (the batcher wraps the USDC and sends each person their part privately).

1 cEARN is 1 vault share (cEARN has 7 decimals, the vault's shares have 18). The batcher holds the vault shares on Sepolia for everyone.

**Page.** Vault stats (total assets, supply APY, utilization, share price), a share price and APY chart, your position decrypted in the browser, and each request's progress. The worker samples the vault every 10 minutes into SQLite (`earn_stats`). Requests are paginated, 8 per page.

**Privacy.** Public: batch totals and the accounts that send to the batcher. Private: each person's deposit, withdrawal and balance. The batcher decrypts each payment it receives to split shares; `/api/earn` never returns those amounts, only the seals made to each user's own viewing key.

**Yield.** The vault's market lends NEAR Intents testnet USDC against NEAR Intents testnet USDT (fixed 1:1 oracle, AdaptiveCurveIrm, 86% LLTV). A test borrower keeps utilization near 90%, so the vault earns real Morpho interest. When utilization drops below 85%, the batcher borrows against fresh test USDT to bring it back to 90%.

| Earn piece | Address |
| --- | --- |
| Earn batcher (Stellar) | `GBVHCN2DZKZJHQOX4YWM2OLLB7MIWYB4O3U3NORXSSV3WV2X37KS3B3S` |
| cUSDC, also used by Earn (Stellar) | `CCZSS76R3KT3DFA7HX37L3UUMKVCB6OP4QPLVYPRVQNYVFGXU36MIDWE` |
| NEAR Intents Testnet USDC (Stellar asset) | `USDC:GDXABUSRHP4YA5CELHLNJQ4M3TX2BSJ6PEMDFCG2RA4PQLAQLRMFFQAN` |
| EARN share token / cEARN (Stellar) | `CAV32KDYSS3K2G6FBPPAAYNOBFF2JMN6G5QFSJXGDFK67KPS3DHVHPE3` / `CBG2YQMVDJBZLMCWU545GBYTBRVFWQL2BE2JUGIAWNRB7ZVU3ICP5HIT` |
| Coffer Earn USDC vault (Sepolia) | `0x428c4a7b0f160e9334D4B8755bF49bD1f6753f8b` |
| Morpho market adapter (Sepolia) | `0xD83E6927eB9Bb60fe8999Ff15B3187393f63ECcb` |
| Morpho market id (Sepolia) | `0x09372ca465f71709e29e23436cc548c62c97b4bd2cc639ed8f8933ac3f8bafd9` |
| Fixed price oracle (Sepolia) | `0xef5d9aa00eeE03f08D9D8b78326BEE61035fBAB1` |
| Batcher wallet (Sepolia) | `0x9296301eF9025408f069DE71Fdcd8e80D8a30758` |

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

## Architecture

| Part | What it does |
| --- | --- |
| **Frontend** | Next.js 16 (App Router) and React 19. The browser makes zero-knowledge proofs with bb.js (Barretenberg), served from `public/vendor/bb`. The browser never calls Stellar RPC directly; it uses Coffer's `/api/rpc`. |
| **Server and indexer** | Next.js API routes on Node.js. A SQLite database (`coffer.sqlite`, via Node's built-in `node:sqlite`) stores indexed confidential-token events, the token list, Safe records and proposals, and saved proofs. It lives in `/data` when a volume is mounted, otherwise in `.data`. |
| **Chain** | Soroban contracts on Stellar Testnet: OpenZeppelin confidential tokens, verifier, factory and auditor registry, plus Coffer's Safe contracts. The chain is the source of truth. |
| **Contracts** | `contracts/coffer-safe` (M-of-N smart account), `contracts/coffer-swap` (swap settler) and `contracts/coffer-test-token` (mintable SEP-41 test token), plus `contracts/earn-evm` (Earn's price oracle and Morpho vault deploy on Ethereum Sepolia). |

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
| `/api/faucet` | POST | Test XLM from Friendbot; NEAR Intents testnet USDC and USDT (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents) from Coffer's operator float (409 with `needsTrustline` until the account trusts the asset); or test EURC and WBTC minted by Coffer's operator. |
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
| `/api/earn/faucet` | POST | 100 test USDC (NEAR Intents testnet USDC) from Coffer's operator, once an hour per account. |
| `/api/proofs` | POST | Saves a payment proof and returns its `/proof/…` link. |
| `/api/proofs/[id]` | GET | One stored proof with its transaction details. |

### App pages

| Route | Page |
| --- | --- |
| `/` | Landing page |
| `/app` | Your Accounts & Safes |
| `/app/new` | New transaction |
| `/app/wallet/[tab]` | Personal wallet (Home, Assets, Transactions, Swap, Earn, Address book, Auditor & Proofs, Settings) |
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
| NEAR Intents USDC (Stellar Asset Contract) | `CAUCAPON6T6IQXLTBPRFAOZY2G2TX7IXG4DXL36IDPDIH5I7WMSVP6GK` | cUSDC | `CCZSS76R3KT3DFA7HX37L3UUMKVCB6OP4QPLVYPRVQNYVFGXU36MIDWE` |
| Test EURC | `CDOAGQRYOADRKZMBCQUUIM5VNR5ZUJDTHMUWLNXHU7GNKDQSE5VE2KHA` | cEURC | `CAGEJSYJFBHKULUY4GL3M5LKT26LNA2KYGKFSQ32CJOPAD6EN6EJFWA7` |
| Test WBTC | `CA5JD5N3FNXYTXOGABBQMMZUSSGXOJDUUMZYBDVJQV6267CDJY3LVAWT` | cWBTC | `CDHFZO3WIUYPKBZMH3M2SKYGQQ3MQIPDRL5L7XJ64PB7GZRN3WBCULXU` |
| NEAR Intents USDT (Stellar Asset Contract) | `CDBFKWNMTBKYBXII3IJMOAB56W2ZHGT6QMWUUIVHY7GO3NBBJHBH4U7P` | cUSDT | `CCFLVQ5MTQLPK4VPGMV6LBPLRXD5BGTQAXCQEWJLMS765KR6BJCHTOAG` |

cUSDC and cUSDT wrap NEAR Intents testnet USDC and USDT (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents; issuer `GDXABUSRHP4YA5CELHLNJQ4M3TX2BSJ6PEMDFCG2RA4PQLAQLRMFFQAN`), so they match the NEAR Intents testnet USDC and USDT on Ethereum Sepolia that the bridge uses. `scripts/migrate-tidepool-tokens.mjs` set them up (Stellar Asset Contract, confidential wrapper through Coffer's factory, operator trustline and faucet float). The earlier cUSDC (`CATLQ5M4GFPTNGEZXB26AFQC2HK32NIRYPSSHPWUJEWSQ2ETUMJLYGHF`) and cUSDT (`CDC223CPMHE5T52DBQPAXCT2TII2UEWGSN3NIZ6WGKRTSBIC2UIO7REF`) over Coffer's own test tokens are retired; they are kept under `legacy` in `deployment.json`.

Every Coffer Safe is its own contract deployed from the Coffer Safe code above. There is no separate Safe factory.

## Earn contracts (Ethereum Sepolia)

Earn deposits are batched and decrypted on Stellar, routed through NEAR Intents (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents) to USDC on Ethereum Sepolia, then deposited into the Morpho vault. All addresses are in [`contracts/earn-evm/deployment.sepolia.json`](contracts/earn-evm/deployment.sepolia.json).

| Contract | What it is | Address |
| --- | --- | --- |
| Fixed price oracle | Coffer's own contract (`contracts/earn-evm`). Always prices 1 USDT = 1 USDC. | [`0xef5d9aa00eeE03f08D9D8b78326BEE61035fBAB1`](https://sepolia.etherscan.io/address/0xef5d9aa00eeE03f08D9D8b78326BEE61035fBAB1) |
| Coffer Earn USDC vault | Morpho VaultV2, created through Morpho's VaultV2 factory. | [`0x428c4a7b0f160e9334D4B8755bF49bD1f6753f8b`](https://sepolia.etherscan.io/address/0x428c4a7b0f160e9334D4B8755bF49bD1f6753f8b) |
| Morpho market adapter | MorphoMarketV1AdapterV2, created through Morpho's adapter factory. Connects the vault to the market. | [`0xD83E6927eB9Bb60fe8999Ff15B3187393f63ECcb`](https://sepolia.etherscan.io/address/0xD83E6927eB9Bb60fe8999Ff15B3187393f63ECcb) |
| Morpho Blue | Morpho's lending contract that holds the market. | [`0xd011EE229E7459ba1ddd22631eF7bF528d424A14`](https://sepolia.etherscan.io/address/0xd011EE229E7459ba1ddd22631eF7bF528d424A14) |
| AdaptiveCurveIrm | Morpho's interest rate model for the market. | [`0x8C5dDCD3F601c91D1BF51c8ec26066010ACAbA7c`](https://sepolia.etherscan.io/address/0x8C5dDCD3F601c91D1BF51c8ec26066010ACAbA7c) |
| VaultV2 factory | Morpho's factory that created the vault. | [`0xb3fE2D5f8Af90f194B01db546397058Fcebb85D1`](https://sepolia.etherscan.io/address/0xb3fE2D5f8Af90f194B01db546397058Fcebb85D1) |
| Adapter factory | Morpho's factory that created the adapter. | [`0x5481f54CACdf0aECE9f71F2Bb2c0A8e44b2d5D81`](https://sepolia.etherscan.io/address/0x5481f54CACdf0aECE9f71F2Bb2c0A8e44b2d5D81) |
| NEAR Intents testnet USDC | Loan token of the market and asset of the vault. | [`0x2e6AD9E6D59bB4585ea0E6762c3b637dde29DAD2`](https://sepolia.etherscan.io/address/0x2e6AD9E6D59bB4585ea0E6762c3b637dde29DAD2) |
| NEAR Intents testnet USDT | Collateral token of the market. | [`0x650F12bA31777DE8Ded47287a8CC86bE737646fe`](https://sepolia.etherscan.io/address/0x650F12bA31777DE8Ded47287a8CC86bE737646fe) |

The Morpho market id is `0x09372ca465f71709e29e23436cc548c62c97b4bd2cc639ed8f8933ac3f8bafd9` (USDC loan, USDT collateral, 86% LLTV). The oracle was deployed in [this transaction](https://sepolia.etherscan.io/tx/0x5372f075fd58defdf01bb50d5e1794de12948d65f8ff8f612b2880fdcb285e4d), the market was created in [this one](https://sepolia.etherscan.io/tx/0x26d07edcf7bc1e75da551b863685326ade958ee1c0afad4a0ba9d3867c75fe3b), and the vault in [this one](https://sepolia.etherscan.io/tx/0xbe6acace4631863b4a112b04fbe64c31de1d96ffc314f9367aefa73ade5bc95a).

## Smart contracts

The three Stellar contracts are Rust Soroban contracts using `soroban-sdk` 28, in the workspace under [`contracts/`](contracts). The Ethereum Sepolia side of Earn is in [`contracts/earn-evm`](contracts/earn-evm).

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

A SEP-41 test token. Coffer's operator is the admin and the only account that can mint, so the faucet can hand out test EURC and WBTC. No trustlines are needed. (USDC and USDT are NEAR Intents (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents) Stellar assets, not this contract.)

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

### Earn on Ethereum Sepolia (`contracts/earn-evm`)

Earn deposits reach Sepolia through NEAR Intents (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents) and go into the **Coffer Earn USDC** vault, a Morpho VaultV2. The vault lends into a Morpho Blue market through a Morpho market adapter. The vault, market and adapter are Morpho's own audited contracts, created through Morpho's factories and given Coffer's settings.

Coffer's own contract here is `FixedPriceOracle.sol`, the market's price oracle. It always returns 1:1 (`1e36`), because the USDC and USDT both have 6 decimals. `script/Deploy.s.sol` deploys the oracle and sets up the market, vault and adapter. See [`contracts/earn-evm/README.md`](contracts/earn-evm/README.md).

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
| `COFFER_OPERATOR_SECRET` | Secret key of Coffer's operator account, used by the server to pay faucet USDC and USDT from its NEAR Intents (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents) float, mint faucet EURC and WBTC, and register Safe auditor IDs. Set it only as a server secret. |
| `COFFER_MAKER_ADDRESSES` | Market maker accounts for Swap: comma-separated `G…` addresses. Each needs a private balance on all 5 tokens. |
| `COFFER_MAKER_SECRET` | Secret key of the market maker the bot runs as (one of `COFFER_MAKER_ADDRESSES`). Server secret. Without it the bot stays off. |
| `COFFER_MAKER_FROM_LEDGER` | Ledger to start reading the maker's history from. |
| `COFFER_MAKER_BOT` / `COFFER_EARN_WORKER` | Set to `off` to skip the maker bot or the Earn batcher. |
| `COFFER_EARN_STELLAR_SECRET` | Secret key of the Earn batcher account on Stellar Testnet. Server secret. |
| `COFFER_EARN_EVM_KEY` | Private key of the Earn batcher wallet on Ethereum Sepolia. Server secret. |
| `SEPOLIA_RPC_URL` | Ethereum Sepolia RPC URL for the Earn batcher. Defaults to a public endpoint. |
| `COFFER_DATA_DIR` | Folder for the SQLite database. Defaults to `/data` if it exists, otherwise `.data`. |
| `COINGECKO_API_KEY` | CoinGecko Pro API key for prices. Without it the public CoinGecko API is used. |
| `STELLAR_RPC_URL` | Stellar Testnet RPC URL. |
| `STELLAR_HORIZON_URL` | Stellar Testnet Horizon URL. |

The setup scripts `scripts/setup-testnet.mjs` and `scripts/deploy-test-tokens.mjs` also read `RPC_URL` and `SECRETS_FILE`. `scripts/e2e.mjs`, `scripts/e2e-safe.mjs` and `scripts/e2e-swap.mjs` run end-to-end checks on Testnet. `node scripts/e2e-swap.mjs [baseUrl]` runs a settled, a declined, a cancelled and an expired swap with two test wallets. `node scripts/e2e-earn.mjs [baseUrl]` runs a full Earn deposit and withdrawal with a test wallet. `scripts/setup-earn.mjs` sets up the Earn accounts and tokens once.

## Deploying on Railway

Coffer runs as a Node service on Railway.

1. Create a Railway service from this repository.
2. Mount a volume at `/data` so the SQLite database survives redeploys.
3. Set `COFFER_OPERATOR_SECRET`, `COFFER_MAKER_ADDRESSES`, `COFFER_MAKER_SECRET`, `COFFER_MAKER_FROM_LEDGER`, `COFFER_EARN_STELLAR_SECRET`, `COFFER_EARN_EVM_KEY` and `SEPOLIA_RPC_URL` (and optionally `COINGECKO_API_KEY`) as service variables.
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

The Earn batcher (`scripts/earn-worker.mjs`) and the market maker bot (`scripts/maker-bot.mjs`, see Confidential swap) start the same way. The Earn batcher starts from [`src/instrumentation.ts`](src/instrumentation.ts) when the server boots, as its own Node process with the server's variables, and restarts 30 seconds after a crash. Its log lines start with `[earn]`. Set `COFFER_EARN_WORKER=off` to skip it, for example when you run the worker separately.

## Project structure

```
coffer/
├── contracts/
│   ├── coffer-safe/            # M-of-N Safe smart account (Rust)
│   ├── coffer-swap/            # swap settler (Rust)
│   ├── coffer-test-token/      # SEP-41 mintable test token (Rust)
│   ├── earn-evm/               # Earn on Ethereum Sepolia: FixedPriceOracle and Morpho vault deploy (Foundry)
│   └── wasm/                   # prebuilt contract WASM
├── public/
│   ├── favicon.svg
│   ├── tokens/                 # token logos
│   └── wallets/                # wallet marks
├── scripts/
│   ├── vendor-bb.mjs           # copies the bb.js browser bundle into public/vendor/bb
│   ├── setup-testnet.mjs       # Testnet setup
│   ├── deploy-test-tokens.mjs  # deploys the test tokens
│   ├── e2e.mjs                 # wallet end-to-end check
│   ├── e2e-safe.mjs            # Safe end-to-end check
│   ├── e2e-swap.mjs            # Swap end-to-end check
│   ├── setup-earn.mjs          # one-time Earn setup (accounts, cEARN, Sepolia wallet)
│   ├── earn-worker.mjs         # Earn batcher: batches, bridge, Morpho vault, payouts
│   ├── maker-bot.mjs           # market maker bot: auto-quotes and auto-settles swaps
│   ├── e2e-maker-bot.mjs       # live test of the maker bot (timings)
│   ├── migrate-tidepool-tokens.mjs # moves cUSDC / cUSDT onto NEAR Intents testnet USDC / USDT (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents)
│   └── e2e-earn.mjs            # Earn end-to-end check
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
│       ├── client/             # wallet engine, proving, Safes, signers, viewing keys
│       ├── server/             # SQLite, indexer, chain access, Safes, proofs, prices
│       ├── config.ts
│       ├── deployment.json     # Testnet addresses
│       ├── docs-nav.ts
│       ├── safe-core.ts
│       ├── swap-core.ts        # swap sealing, checks and signatures
│       └── earn-core.ts        # Earn request types, steps and signatures
├── package.json
└── railway.json
```

## Docs

The in-app docs have one page per topic:

| Page | Path |
| --- | --- |
| Overview | [`/docs`](https://coffer-production-3f30a51f.up.railway.app/docs) |
| Quick Start | [`/docs/getting-started`](https://coffer-production-3f30a51f.up.railway.app/docs/getting-started) |
| Personal Confidential Wallet | [`/docs/personal-wallet`](https://coffer-production-3f30a51f.up.railway.app/docs/personal-wallet) |
| Confidential Swap | [`/docs/swap`](https://coffer-production-3f30a51f.up.railway.app/docs/swap) |
| Earn | [`/docs/earn`](https://coffer-production-3f30a51f.up.railway.app/docs/earn) |
| Creating a Confidential Safe | [`/docs/confidential-safes`](https://coffer-production-3f30a51f.up.railway.app/docs/confidential-safes) |
| Proposing, Co-Signing & Executing | [`/docs/co-signing-and-queue`](https://coffer-production-3f30a51f.up.railway.app/docs/co-signing-and-queue) |
| Selective Disclosure Proofs | [`/docs/selective-disclosure`](https://coffer-production-3f30a51f.up.railway.app/docs/selective-disclosure) |
| Auditor View | [`/docs/auditor-view`](https://coffer-production-3f30a51f.up.railway.app/docs/auditor-view) |
| How Privacy Works | [`/docs/privacy-model`](https://coffer-production-3f30a51f.up.railway.app/docs/privacy-model) |
| Stellar Testnet Contracts & Tokens | [`/docs/testnet-contracts`](https://coffer-production-3f30a51f.up.railway.app/docs/testnet-contracts) |
| FAQ & Key Safety | [`/docs/faq`](https://coffer-production-3f30a51f.up.railway.app/docs/faq) |

## Tech stack

| Area | Technology |
| --- | --- |
| App | Next.js 16, React 19, TypeScript, Tailwind CSS 4 |
| UI | Radix UI (dialog, dropdown menu, select), Phosphor icons, TanStack Query, qrcode.react |
| Stellar | `@stellar/stellar-sdk`, Varial Wallet (`@stellar/varial-sdk`), Soroban |
| Confidential tokens | OpenZeppelin stellar-confidential 0.8.0, `stellar-confidential-token-sdk`, bb.js (UltraHonk) |
| Storage | SQLite (`node:sqlite`) |
| Contracts | Rust, `soroban-sdk` 28 |
| Hosting | Railway |

## Credits

- Confidential tokens, verifier, factory and auditor registry by OpenZeppelin (stellar-confidential).
- Zero-knowledge proving with Noir and Barretenberg (UltraHonk).
- Wallet signing with Varial Wallet.
- Prices from CoinGecko.
