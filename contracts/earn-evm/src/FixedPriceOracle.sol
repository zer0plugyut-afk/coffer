// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title FixedPriceOracle
/// @notice Morpho Blue IOracle returning a constant price: 1 collateral token = 1 loan token.
/// @dev price() is the value of 1 unit of collateral in loan units, scaled by 1e36.
///      Both Tidepool USDT and USDC use 6 decimals, so 1:1 = 1e36.
contract FixedPriceOracle {
    uint256 public immutable PRICE;

    constructor(uint256 price_) {
        PRICE = price_;
    }

    function price() external view returns (uint256) {
        return PRICE;
    }
}
