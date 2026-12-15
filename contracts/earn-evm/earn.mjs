// Coffer Earn (Ethereum Sepolia) helpers: Morpho VaultV2 "Coffer Earn USDC".
// Env: ALCHEMY_API_KEY (or SEPOLIA_RPC_URL); signer key from COFFER_EARN_KEY or the file at
// COFFER_EARN_KEY_FILE (default /workspace/coffer-secrets/sepolia-tidepool.key). Never log the key.
import { ethers } from "ethers";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const deployment = JSON.parse(fs.readFileSync(path.join(here, "deployment.sepolia.json"), "utf8"));
const D = deployment.contracts;

const VAULT_ABI = [
  "function deposit(uint256 assets, address receiver) returns (uint256)",
  "function redeem(uint256 shares, address receiver, address owner) returns (uint256)",
  "function totalAssets() view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function convertToAssets(uint256) view returns (uint256)",
  "function previewRedeem(uint256) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function liquidityAdapter() view returns (address)",
];
const ERC20_ABI = [
  "function approve(address,uint256) returns (bool)",
  "function allowance(address,address) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function mint(address,uint256)",
];
const MORPHO_ABI = [
  "function market(bytes32) view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee)",
];
const IRM_ABI = [
  "function borrowRateView((address loanToken,address collateralToken,address oracle,address irm,uint256 lltv) marketParams,(uint128 totalSupplyAssets,uint128 totalSupplyShares,uint128 totalBorrowAssets,uint128 totalBorrowShares,uint128 lastUpdate,uint128 fee) market) view returns (uint256)",
];

export function provider() {
  const url = process.env.SEPOLIA_RPC_URL || ("https://eth-sepolia.g.alchemy.com/v2/" + process.env.ALCHEMY_API_KEY);
  return new ethers.JsonRpcProvider(url, 11155111, { staticNetwork: true });
}
export function signer(p = provider()) {
  const key = process.env.COFFER_EARN_KEY ||
    fs.readFileSync(process.env.COFFER_EARN_KEY_FILE || "/workspace/coffer-secrets/sepolia-tidepool.key", "utf8").trim();
  return new ethers.Wallet(key, p);
}
const vault = (r) => new ethers.Contract(D.vault, VAULT_ABI, r);
const usdc = (r) => new ethers.Contract(D.usdc, ERC20_ABI, r);

/** Deposit USDC (6-dec base units, bigint|string|number) into the vault; shares go to receiver. */
export async function depositToVault(amount, receiver, s = signer()) {
  const assets = BigInt(amount);
  receiver = receiver || s.address;
  const u = usdc(s);
  if ((await u.allowance(s.address, D.vault)) < assets) await (await u.approve(D.vault, ethers.MaxUint256)).wait();
  const v = vault(s);
  const gas = await v.deposit.estimateGas(assets, receiver);
  const tx = await v.deposit(assets, receiver, { gasLimit: (gas * 15n) / 10n });
  const rc = await tx.wait();
  return { txHash: rc.hash, assets: assets.toString(), receiver };
}

/** Redeem vault shares (18-dec) owned by the signer; USDC goes to receiver (default signer). */
export async function redeemFromVault(shares, receiver, s = signer()) {
  const sh = BigInt(shares);
  receiver = receiver || s.address;
  const expected = await vault(s).previewRedeem(sh);
  // 50% gas headroom: interest accrual + Morpho deallocation can use more gas than the estimate.
  const gas = await vault(s).redeem.estimateGas(sh, receiver, s.address);
  const rc = await (await vault(s).redeem(sh, receiver, s.address, { gasLimit: (gas * 15n) / 10n })).wait();
  return { txHash: rc.hash, shares: sh.toString(), expectedAssets: expected.toString(), receiver };
}

/** Vault + market stats. APYs are compounded from Morpho's per-second borrow rate. */
export async function readVaultStats(p = provider()) {
  const v = vault(p);
  const m = deployment.market;
  const mp = [m.loanToken, m.collateralToken, m.oracle, m.irm, BigInt(m.lltv)];
  const [totalAssets, totalSupply, oneShare, mk] = await Promise.all([
    v.totalAssets(), v.totalSupply(), v.convertToAssets(10n ** 24n),
    new ethers.Contract(D.morpho, MORPHO_ABI, p).market(m.id),
  ]);
  const ratePerSec = await new ethers.Contract(m.irm, IRM_ABI, p).borrowRateView(mp, [...mk]);
  const util = mk.totalSupplyAssets > 0n ? Number(mk.totalBorrowAssets) / Number(mk.totalSupplyAssets) : 0;
  const r = Number(ratePerSec) / 1e18;
  const borrowApy = Math.expm1(r * 31536000);
  const fee = Number(mk.fee) / 1e18;
  const supplyApy = Math.expm1(r * 31536000 * util * (1 - fee));
  return {
    vault: D.vault,
    totalAssets: ethers.formatUnits(totalAssets, 6),
    totalShares: ethers.formatUnits(totalSupply, 18),
    sharePrice: ethers.formatUnits(oneShare, 12), // USDC per 1 share (12-dp precision)
    market: {
      id: m.id,
      totalSupply: ethers.formatUnits(mk.totalSupplyAssets, 6),
      totalBorrow: ethers.formatUnits(mk.totalBorrowAssets, 6),
      utilization: util,
    },
    borrowApy, supplyApy,
  };
}
