// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {FixedPriceOracle} from "../src/FixedPriceOracle.sol";

struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }

interface IMorpho {
    function createMarket(MarketParams memory) external;
    function supplyCollateral(MarketParams memory, uint256 assets, address onBehalf, bytes memory data) external;
    function borrow(MarketParams memory, uint256 assets, uint256 shares, address onBehalf, address receiver) external returns (uint256, uint256);
}
interface ITok { function mint(address,uint256) external; function approve(address,uint256) external returns (bool); function isMinter(address) external view returns (bool); function setMinter(address,bool) external; }
interface IVaultFactory { function createVaultV2(address owner, address asset, bytes32 salt) external returns (address); }
interface IAdapterFactory { function createMorphoMarketV1AdapterV2(address vault) external returns (address); }
interface IVault {
    function setCurator(address) external; function setName(string memory) external; function setSymbol(string memory) external;
    function submit(bytes memory) external; function setIsAllocator(address,bool) external; function addAdapter(address) external;
    function increaseAbsoluteCap(bytes memory,uint256) external; function increaseRelativeCap(bytes memory,uint256) external;
    function setLiquidityAdapterAndData(address, bytes memory) external; function setMaxRate(uint256) external;
    function deposit(uint256 assets, address receiver) external returns (uint256);
}

contract Deploy is Script {
    address constant MORPHO = 0xd011EE229E7459ba1ddd22631eF7bF528d424A14;
    address constant IRM = 0x8C5dDCD3F601c91D1BF51c8ec26066010ACAbA7c;
    address constant VF = 0xb3fE2D5f8Af90f194B01db546397058Fcebb85D1;
    address constant AF = 0x5481f54CACdf0aECE9f71F2Bb2c0A8e44b2d5D81;
    address constant USDC = 0x2e6AD9E6D59bB4585ea0E6762c3b637dde29DAD2;
    address constant USDT = 0x650F12bA31777DE8Ded47287a8CC86bE737646fe;
    uint256 constant LLTV = 0.86e18;
    uint256 constant SEED = 1_000_000e6;   // vault seed deposit
    uint256 constant COLL = 2_000_000e6;   // borrower collateral
    uint256 constant BORROW = 900_000e6;   // 90% utilization of SEED

    function run() external {
        uint256 pk = vm.envUint("PK");
        address me = vm.addr(pk);
        vm.startBroadcast(pk);

        if (!ITok(USDC).isMinter(me)) ITok(USDC).setMinter(me, true);
        if (!ITok(USDT).isMinter(me)) ITok(USDT).setMinter(me, true);

        FixedPriceOracle oracle = new FixedPriceOracle(1e36);
        MarketParams memory mp = MarketParams(USDC, USDT, address(oracle), IRM, LLTV);
        IMorpho(MORPHO).createMarket(mp);

        address vault = IVaultFactory(VF).createVaultV2(me, USDC, keccak256("coffer-earn-usdc-v1"));
        IVault v = IVault(vault);
        v.setName("Coffer Earn USDC");
        v.setSymbol("cfEARN-USDC");
        v.setCurator(me);
        address adapter = IAdapterFactory(AF).createMorphoMarketV1AdapterV2(vault);

        bytes[] memory calls = new bytes[](7);
        calls[0] = abi.encodeCall(IVault.setIsAllocator, (me, true));
        calls[1] = abi.encodeCall(IVault.addAdapter, (adapter));
        bytes memory id0 = abi.encode("this", adapter);
        bytes memory id1 = abi.encode("collateralToken", USDT);
        bytes memory id2 = abi.encode("this/marketParams", adapter, mp);
        calls[2] = abi.encodeCall(IVault.increaseAbsoluteCap, (id0, 1e15));
        calls[3] = abi.encodeCall(IVault.increaseAbsoluteCap, (id1, 1e15));
        calls[4] = abi.encodeCall(IVault.increaseAbsoluteCap, (id2, 1e15));
        calls[5] = abi.encodeCall(IVault.increaseRelativeCap, (id0, 1e18));
        calls[6] = abi.encodeCall(IVault.increaseRelativeCap, (id1, 1e18));
        for (uint256 i; i < calls.length; i++) { v.submit(calls[i]); (bool ok, bytes memory r) = vault.call(calls[i]); require(ok, string(r)); }
        v.submit(abi.encodeCall(IVault.increaseRelativeCap, (id2, 1e18)));
        v.increaseRelativeCap(id2, 1e18);

        v.setLiquidityAdapterAndData(adapter, abi.encode(mp));
        v.setMaxRate(200e16 / uint256(365 days));

        // Seed the vault (flows into the market via the liquidity adapter)
        ITok(USDC).mint(me, SEED);
        ITok(USDC).approve(vault, type(uint256).max);
        v.deposit(SEED, me);

        // Borrower: USDT collateral, borrow USDC to ~90% utilization
        ITok(USDT).mint(me, COLL);
        ITok(USDT).approve(MORPHO, type(uint256).max);
        IMorpho(MORPHO).supplyCollateral(mp, COLL, me, "");
        IMorpho(MORPHO).borrow(mp, BORROW, 0, me, me);

        vm.stopBroadcast();
        console2.log("ORACLE", address(oracle));
        console2.log("VAULT", vault);
        console2.log("ADAPTER", adapter);
    }
}
