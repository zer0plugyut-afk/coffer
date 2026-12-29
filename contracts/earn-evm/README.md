# Coffer Earn on Ethereum Sepolia

> **Retired prototype.** Current Coffer Earn and Borrow run natively on Stellar Testnet. This folder is kept for reference and is not needed to run Coffer.


This folder holds the Ethereum Sepolia side of Earn. Funds reach Sepolia from Stellar through NEAR Intents (via [Tidepool](https://www.usetidepool.tech), the testnet version of NEAR Intents).

Earn deposits go into the **Coffer Earn USDC** vault (`cfEARN-USDC`), a Morpho VaultV2 that holds NEAR Intents testnet USDC. The vault lends that USDC through a Morpho market adapter into a Morpho Blue market, where USDC is lent against USDT collateral. The market uses a fixed 1:1 price oracle, Morpho's AdaptiveCurveIrm interest model and an 86% liquidation threshold (LLTV). A test borrower keeps the market about 90% borrowed, so the vault earns real interest.

The vault, market and adapter are Morpho's own audited contracts. They were created through Morpho's factories and given Coffer's settings, so there is no Coffer code for them. The only contract written for Coffer here is the price oracle.

All addresses and transaction hashes are in [`deployment.sepolia.json`](deployment.sepolia.json).

## Files

| File | What it is |
| --- | --- |
| `src/FixedPriceOracle.sol` | Coffer's price oracle for the Morpho market. It always returns 1:1 (`1e36`, since both tokens have 6 decimals). |
| `script/Deploy.s.sol` | Foundry deploy script: deploys the oracle, creates the market, creates the vault and adapter through Morpho's factories, sets roles, caps, the liquidity adapter and max rate, seeds the vault and opens the borrower position. |
| `earn.mjs` | Helpers: `depositToVault(amount, receiver)`, `redeemFromVault(shares, receiver)` and `readVaultStats()`. |
| `stats.mjs` | Prints the vault and market stats. |
| `verify.mjs` | End-to-end check: mints 100 test USDC, deposits, waits, accrues interest and redeems. |
| `deployment.sepolia.json` | Deployed addresses, market parameters and transaction hashes. |
| `lib/` | forge-std, morpho-blue and vault-v2, linked as git submodules at their official GitHub repos. |

USDC has 6 decimals and vault shares have 18.

## Setup

```bash
git submodule update --init --recursive
cd contracts/earn-evm
forge build
npm install
```

## Environment

| Variable | Purpose |
| --- | --- |
| `SEPOLIA_RPC_URL` | Sepolia RPC URL. If unset, the scripts use Alchemy with `ALCHEMY_API_KEY`. |
| `ALCHEMY_API_KEY` | Alchemy key, used when `SEPOLIA_RPC_URL` is unset. |
| `COFFER_EARN_KEY` | Private key of the Sepolia wallet that signs. |
| `COFFER_EARN_KEY_FILE` | Path to a file holding that private key, used when `COFFER_EARN_KEY` is unset. |
| `PK` | Private key read by the Foundry deploy script. |
| `WAIT_S` | Seconds `verify.mjs` waits between deposit and redeem (default 180). |

Never commit keys or `.env` files.

## Deploy

The contracts in `deployment.sepolia.json` are already live. To deploy a fresh set:

```bash
export PK=<private key of the deployer>
forge script script/Deploy.s.sol --rpc-url "$SEPOLIA_RPC_URL" --broadcast
```

The script prints the oracle, vault and adapter addresses. The deployer must be able to mint the test USDC and USDT.

## Scripts

```bash
node stats.mjs     # vault size, share price, market utilization and APYs
node verify.mjs    # deposit 100 USDC, wait, accrue interest, redeem
```

The earlier Earn batcher used the helpers in `earn.mjs` to deposit into and redeem from this vault.
