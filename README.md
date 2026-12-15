# Coffer

Coffer is a confidential wallet and M-of-N Safe for Stellar Testnet, built on OpenZeppelin's confidential tokens (cXLM, cUSDC, cEURC, cWBTC, cUSDT).

Live app: https://coffer-production-3f30a51f.up.railway.app · Docs: https://coffer-production-3f30a51f.up.railway.app/docs

## Names in the app and on chain

| In Coffer | Contract call (OpenZeppelin stellar-confidential) |
| --- | --- |
| Shield | `deposit` |
| Unshield | `withdraw` |
| Private Send (Send privately) | `confidential_transfer` |
| Move to spendable (Merge pending) | `merge` |

## Features

- **Personal wallet**: public and private balances for 5 tokens, Shield, Merge pending, Send privately, Unshield, Send publicly, Testnet faucet, and Transactions with decrypted private-payment amounts.
- **Portfolio value**: a USD portfolio card on the wallet and Safe Home and Assets pages. It follows the Public/Private switch; private and combined totals appear once the private balance is unlocked. Each asset row shows its USD price, USD value, 24-hour change and a 7-day price line. Prices come from `GET /api/prices`, which fetches mainnet prices on the server and caches them for about 60 seconds.
- **Token menu**: a three-dot button at the end of each token row opens Shield, Send privately, Send publicly or Unshield for that token, with the setup step first if needed.
- **Merge amounts**: merge rows in the activity and on the read-only viewing page (`/view/[address]`) show the amount moved to spendable, rebuilt from the shields and private payments received since the previous merge.
- **Confidential Safes**: M-of-N approval queue, co-signer invite links, per-Safe auditor.
- **Changing co-signers**: in a Safe's Settings, **Change co-signers** proposes a new co-signer list and threshold (proposal kind `owners`). The current co-signers approve it under the current threshold, and executing it calls the Safe's `update_owners`, which needs the Safe's own M-of-N authorization. New co-signers use the existing invite link (same Safe key).
- **Auditor access**: read-only viewing links and one-click payment proof links that need no wallet.

## Development

```bash
npm install
npm run dev
npm run build
```

`COINGECKO_API_KEY` (optional) lets the server read prices from the CoinGecko Pro API.
