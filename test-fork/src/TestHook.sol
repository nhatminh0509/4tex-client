// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

import {BaseTestHooks} from "@uniswap/v4-core/src/test/BaseTestHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {BeforeSwapDelta, BeforeSwapDeltaLibrary} from "@uniswap/v4-core/src/types/BeforeSwapDelta.sol";

/// @notice Fork-test hook with beforeSwap and afterSwap enabled. It must be placed at an address whose
/// low bits are 0x00C0 (BEFORE_SWAP_FLAG | AFTER_SWAP_FLAG). It has no storage and no immutables, so its
/// runtime code can be copied to such an address with anvil_setCode.
contract TestHook is BaseTestHooks {
    error Blocked();

    event HookDataSeen(address sender, bytes hookData);

    function beforeSwap(address sender, PoolKey calldata, SwapParams calldata, bytes calldata hookData)
        external
        override
        returns (bytes4, BeforeSwapDelta, uint24)
    {
        if (keccak256(hookData) == keccak256(hex"dead")) revert Blocked();
        emit HookDataSeen(sender, hookData);
        return (this.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
    }

    function afterSwap(address, PoolKey calldata, SwapParams calldata, BalanceDelta, bytes calldata)
        external
        pure
        override
        returns (bytes4, int128)
    {
        return (this.afterSwap.selector, 0);
    }
}
