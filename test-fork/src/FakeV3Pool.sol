// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// @notice Looks like a v3 pool (token0/token1/fee/tickSpacing) but was not created by the factory.
/// Used to prove the page rejects pools that the Universal Router would not swap through.
contract FakeV3Pool {
    address public immutable token0;
    address public immutable token1;
    uint24 public constant fee = 500;
    int24 public constant tickSpacing = 10;

    constructor(address _token0, address _token1) {
        token0 = _token0;
        token1 = _token1;
    }
}
