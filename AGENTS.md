# Coffer: instructions for AI agents and judges

Coffer is a confidential wallet for **Stellar Testnet only**, submitted to Stellar Hacks: Full Orbit. Individuals use its personal wallet, and teams use its M-of-N Safe, to hold, send and swap tokens with encrypted amounts, and to earn or borrow privately. Auditors can receive read-only access or proof of a single payment.

- **Live app:** https://coffer.up.railway.app/app (choose **Test key in this browser**, then use **Add funds**)
- **Quick start:** the [README judges table](README.md#for-judges-where-to-look)
- **Full description:** [README.md](README.md)
- **Contracts and real transactions:** [Deployed contracts](README.md#deployed-contracts-and-tokens-stellar-testnet), [Earn and Borrow contracts](README.md#earn-and-borrow-contracts-stellar-testnet), [Verify on-chain](README.md#verify-on-chain)
- **Testnet-only, operator-run and limited parts:** [Status and limitations](README.md#status-and-limitations)

Faucets, the Earn and Borrow batchers, and the swap market maker are run by Coffer. New Blend activity uses **Blend Testnet v2.1**. The Blend USDC faucet pays **25 Blend USDC per wallet every 24 hours**. XOXNO loans need at least **75 XLM or 6 Circle USDC** as collateral.

## Code map

| Path | Contents |
| --- | --- |
| `src/app` | Next.js App Router pages, docs and API routes |
| `src/components/app` | Wallet, Safe, Swap, Earn, Borrow and auditor UI |
| `src/lib/client` | Browser wallet engine, zero-knowledge proving, passkeys and signing |
| `src/lib/server` | SQLite storage, indexer, RPC and server-side feature logic |
| `src/lib/deployment.json` | Public Stellar Testnet contract and account addresses |
| `scripts` | Deployment setup, background workers, market maker and end-to-end tests |
| `contracts` | Rust Soroban contracts: Safe, Swap and test token. `contracts/earn-evm` is a retired Sepolia prototype |

## Rules for working in this repository

- Use Stellar Testnet and disposable test wallets only. Never commit private keys, viewing keys or `.env` files; commit only `.env.example` with empty values.
- End-to-end scripts submit real Testnet transactions. Don't run a second Earn or Borrow batcher against the live batcher's key.
- Run `npm run typecheck` after TypeScript changes and `cargo test` in `contracts/` after contract changes.

## How to run

**Live demo:** [https://coffer.up.railway.app/app](https://coffer.up.railway.app/app). No installation is needed. Choose **Test key in this browser**, get test tokens in **Add funds**, then shield them.

### Prerequisites

- **Git**, and **Node.js 22.13 or newer** with npm. Coffer's server uses Node's built-in `node:sqlite`.
- A modern browser with WebAssembly for making proofs. Passkeys are optional.
- **Only to build or deploy contracts:** [Rust](https://rustup.rs) stable with Cargo, the `wasm32v1-none` target, and the [Stellar CLI](https://developers.stellar.org/docs/tools/developer-tools). Prebuilt contract WASM is included, so you can run the app without Rust.

The local app connects to the existing **Stellar Testnet** contracts listed in `src/lib/deployment.json`. You don't need to deploy anything.

### Install and start

```bash
git clone https://github.com/zer0plugyut-afk/coffer.git
cd coffer
npm ci
cp .env.example .env.local
npm run build
npm start
```

Open [http://localhost:3000/app](http://localhost:3000/app). `npm run build` also copies the browser proving bundle into `public/vendor/bb`. To use another port, run `PORT=8080 npm start`.

The app starts without any environment variables. With none set, you can still get XLM from Friendbot and register, shield, privately send and unshield with tokens your wallet already holds. The full demo needs your own Testnet operator, market maker and batcher keys, as described below. **The easiest way to try every feature as a user is the [live demo](https://coffer.up.railway.app/app).**

### Other local commands

```bash
npm run dev        # development server with hot reload, default http://localhost:3000
npm run typecheck  # TypeScript check
```

### Try the demo

1. Open the wallet and choose **Test key in this browser**.
2. In **Add funds**, get XLM, then claim any other test tokens you want.
3. **Shield** a token, then **Move to spendable**. Send some privately to another registered wallet or **Unshield** it.
4. Try [Swap](https://coffer.up.railway.app/app/wallet/swap), [Earn](https://coffer.up.railway.app/app/wallet/earn), [Borrow](https://coffer.up.railway.app/app/wallet/borrow) or create a Safe from the accounts page.

Local paths for the same pages are `/app/wallet/swap`, `/app/wallet/earn` and `/app/wallet/borrow`.

### Environment variables

All variables are optional for starting the app locally; defaults point at public Stellar Testnet endpoints. Copy [`.env.example`](.env.example) to `.env.local` and fill in only what you need. Next.js reads `.env.local` automatically. Leave unused variables empty. Never commit real keys.

**App server**

| Variable | Purpose |
| --- | --- |
| `PORT` | Port for the production server started with `npm start`. Defaults to `3000`. |
| `COFFER_DATA_DIR` | Folder for the SQLite database. Defaults to `/data` if it exists, otherwise `.data`. |
| `STELLAR_RPC_URL` | Stellar Testnet RPC URL. Defaults to `https://soroban-testnet.stellar.org`. |
| `STELLAR_HORIZON_URL` | Stellar Testnet Horizon URL. Defaults to `https://horizon-testnet.stellar.org`. |
| `COINGECKO_API_KEY` | Server secret. CoinGecko Pro API key for prices. Without it the public CoinGecko API is used. |
| `COFFER_OPERATOR_SECRET` | Server secret. Secret key of Coffer's operator account. Pays faucet USDC and USDT (including Blend USDC) from its Testnet float, mints faucet EURC and WBTC, and registers Safe auditor IDs. Without it these faucets and Safe creation are unavailable. |
| `COFFER_MAKER_ADDRESSES` | Market maker accounts for Swap: comma-separated `G…` addresses. Each needs a private balance on all 5 base tokens. |
| `COFFER_MAKER_SECRET` | Server secret. Secret key of the market maker the bot runs as (one of `COFFER_MAKER_ADDRESSES`). Without it the bot stays off. |
| `COFFER_MAKER_FROM_LEDGER` | Ledger to start reading the maker's history from. Defaults to `0`. |
| `COFFER_MAKER_POLL_MS` | How often the market maker bot checks for swaps, in milliseconds. Defaults to `1500`. |
| `COFFER_BOT_BASE_URL` | Base URL the market maker bot uses to reach the Coffer API. The server passes `http://127.0.0.1:<PORT>` unless this is set. |
| `COFFER_EARN_STELLAR_SECRET` | Server secret. Secret key of the shared Earn and Borrow batcher account on Stellar Testnet. Without it both batchers stay off. |
| `COFFER_EARN_SECRETS_FILE` | Alternative to `COFFER_EARN_STELLAR_SECRET` for local runs: path to a JSON file outside the repo containing `batcherSecret`. |
| `COFFER_MAKER_BOT` | Set to `off` to skip starting the market maker bot with the server. |
| `COFFER_EARN_WORKER` | Set to `off` to skip starting the Earn batcher with the server. |
| `COFFER_BORROW_WORKER` | Set to `off` to skip starting the Borrow batcher with the server. |
| `EARN_BATCH_WINDOW_MS` | How long the Earn batcher waits to collect requests into a batch, in milliseconds. Defaults to `20000`. |
| `EARN_TICK_MS` | Pause between Earn batcher checks, in milliseconds. Defaults to `8000`. |
| `BORROW_POLL_MS` | Pause between Borrow batcher checks, in milliseconds. Defaults to `10000`. |

**Setup and test scripts**

| Variable | Purpose |
| --- | --- |
| `RPC_URL` | Stellar RPC URL for `scripts/setup-testnet.mjs` and `scripts/e2e.mjs`. Defaults to `https://soroban-testnet.stellar.org`. |
| `SECRETS_FILE` | JSON file outside the repo where `scripts/setup-testnet.mjs` stores generated deployment secrets. Defaults to `/workspace/coffer-secrets/testnet.json`; use that default if you will run the later setup scripts, which read that fixed path. |
| `BASE` | Base URL of the Coffer server tested by `scripts/e2e-safe.mjs`. Defaults to `http://localhost:3311`. |
| `COFFER_SECRETS_DIR` | Folder read by `scripts/e2e-swap.mjs` and `scripts/e2e-maker-bot.mjs` for the operator and test-wallet keys. Defaults to `../coffer-secrets/` beside the repo. End the path with `/`. |

**Retired Ethereum Sepolia prototype (not needed to run Coffer)**

| Variable | Purpose |
| --- | --- |
| `SEPOLIA_RPC_URL` | Sepolia RPC URL for `contracts/earn-evm`. If unset, the scripts use Alchemy with `ALCHEMY_API_KEY`. |
| `ALCHEMY_API_KEY` | Server secret. Alchemy key for the retired Sepolia prototype and `scripts/setup-earn.mjs`. |
| `COFFER_EARN_KEY` | Server secret. Private key of the Sepolia wallet that signs for the retired prototype. |
| `COFFER_EARN_KEY_FILE` | Path to a file holding that Sepolia private key, used when `COFFER_EARN_KEY` is unset. |
| `PK` | Server secret. Private key read by the Foundry deploy script in `contracts/earn-evm`. |
| `WAIT_S` | Seconds `contracts/earn-evm/verify.mjs` waits between deposit and redeem. Defaults to `180`. |

Next.js itself sets `NEXT_RUNTIME`; you don't need to set it.

The standalone scripts below use the process environment and don't automatically read `.env.local`. To run one with that file, pass Node's `--env-file=.env.local` option before the script name, for example `node --env-file=.env.local scripts/e2e-safe.mjs`.

### Build and deploy contracts

Build and test Coffer's Rust contracts from the repository root:

```bash
rustup toolchain install stable
rustup target add wasm32v1-none
(cd contracts && stellar contract build && cargo test)
```

The build writes WASM to `contracts/target/wasm32v1-none/release/`. If you want to replace the committed prebuilt files, copy the new files into `contracts/wasm/`:

```bash
cp contracts/target/wasm32v1-none/release/coffer_*.wasm contracts/wasm/
```

**Deploying needs your own Testnet account.** Create and fund a Stellar CLI identity for manual deployments:

```bash
stellar keys generate coffer-deployer --network testnet --fund
```

Manual deployment commands, using the prebuilt or newly copied WASM:

```bash
# Upload the Safe code. Each Safe is a separate instance, created by the app.
stellar contract upload --wasm contracts/wasm/coffer_safe.wasm --source-account coffer-deployer --network testnet

# Deploy a Swap settlement contract (no constructor arguments).
stellar contract deploy --wasm contracts/wasm/coffer_swap.wasm --source-account coffer-deployer --network testnet

# Deploy a mintable test token.
stellar contract deploy --wasm contracts/wasm/coffer_test_token.wasm --source-account coffer-deployer --network testnet -- \
  --admin "$(stellar keys address coffer-deployer)" --name "Test EURC" --symbol EURC --decimals 7
```

After a manual deployment, update the matching entry in `src/lib/deployment.json` (`safeWasmHash`, `swap.contract` or the token entries) and rebuild the app.

**Automated setup.** Run from the repository root. These scripts are for a separate deployment on Testnet. Back up `src/lib/deployment.json` first.

1. `node scripts/setup-testnet.mjs` creates and funds an operator, deploys the auditor registry from OpenZeppelin's existing Testnet code, deploys cXLM through the OpenZeppelin factory and uploads the Safe WASM.
2. `node scripts/deploy-test-tokens.mjs` deploys missing test tokens and their confidential wrappers. Its first deployment created Coffer-mintable versions of all four tokens; USDC and USDT were later moved to classic Stellar assets by `scripts/migrate-tidepool-tokens.mjs`.
3. `node --experimental-strip-types scripts/setup-earn.mjs` sets up the Earn batcher and share tokens. It also performs the retired Sepolia setup.
4. `node --experimental-strip-types scripts/setup-borrow.mjs` sets up Circle Testnet USDC and configures Borrow for Blend Testnet v2.1 and XOXNO Lending.
5. Deploy the Swap contract with the command above and record it under `swap.contract`.

The setup scripts are mostly idempotent: on the committed `deployment.json` they reuse existing contracts. Several of them read fixed paths under `/workspace/coffer-secrets/`, and the Earn and token-migration scripts also need a classic-asset issuer key and other files from the original development setup. Adapt those paths and create the directories before deploying your own copy. To point the app at a new deployment, review all of `src/lib/deployment.json`, including the Blend USDC wrapper and the Earn and Borrow venue entries.

The confidential tokens, verifier, factory and auditor registry come from [OpenZeppelin stellar-confidential](https://github.com/OpenZeppelin/stellar-contracts); Blend, DeFindex and XOXNO are third-party Testnet contracts. Their source is not part of this repository. The retired Sepolia prototype has its [own build instructions](contracts/earn-evm/README.md) and needs Foundry only if you rebuild it.

### Tests

```bash
node scripts/e2e.mjs                         # register, shield, merge, private send, unshield with fresh wallets
BASE=http://localhost:3000 node scripts/e2e-safe.mjs   # Safe and selective disclosure; needs the operator key
node scripts/e2e-swap.mjs http://localhost:3000       # swap flows
node scripts/e2e-maker-bot.mjs https://coffer.up.railway.app
node --experimental-strip-types scripts/test-passkey.mjs
```

These end-to-end scripts submit real Stellar Testnet transactions. `scripts/e2e-swap.mjs` and `scripts/e2e-maker-bot.mjs` need the operator key file (see `COFFER_SECRETS_DIR`). Pass the base URL explicitly, because their default URL is an older deployment. `scripts/e2e-earn.mjs` runs Earn deposits and withdrawals with the local batcher key at `/workspace/coffer-secrets/earn.json` and a separate temporary database, so don't run it against the same batcher as a live server.
