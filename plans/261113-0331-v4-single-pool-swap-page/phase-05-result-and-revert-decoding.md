---
phase: 5
title: "Phase 5: Result and revert decoding"
status: todo
priority: P1
effort: "4h"
dependencies: [4]
---

# Phase 5: Result and revert decoding

## Overview

Show what the swap did, or exactly why it failed, including errors raised inside the hook.

## Requirements

- [x] Success panel: tx hash with explorer link (`chain.blockExplorers.default.url`), status, gas used, effective gas price.
- [x] Decode PoolManager `Swap(id indexed, sender indexed, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)` logs filtered to the selected PoolId; show amounts in token units with signs explained (negative = paid into the pool).
- [x] Compute the user's actual token deltas from ERC20 Transfer logs and the native balance change, and for exact output warn when received < requested.
- [x] Revert decoder used by both the simulation and failed receipts (replay the tx with `call` at its block to get revert data):
  1. Unwrap `WrappedError(address target, bytes4 selector, bytes reason, bytes details)` recursively; show target, the hook function selector, and the inner reason.
  2. Decode known errors from a local list: PoolManager and Hooks errors, V4Router `V4TooLittleReceived` / `V4TooMuchRequested`, Universal Router `DeadlinePassed` / `ExecutionFailed`, Permit2 `AllowanceExpired` / `InsufficientAllowance`, ERC20 `Error(string)`, `Panic(uint256)`.
  3. Otherwise show the raw selector and data.
- [x] Hook ABI input: a textarea where the user pastes the hook's ABI JSON so the hook's own custom errors decode by name; its error fragments are passed to `decodeRevert` as `extraAbis` and saved in localStorage keyed by chainId and hook address.

## Files to Create

- `src/v4/errors.ts` (error ABI list + `decodeRevert`)
- `src/v4/errors.test.ts`
- `src/components/tx-result.tsx`

## Implementation Steps

1. Collect error signatures from v4-core `IPoolManager.sol`, `Hooks.sol`, `CustomRevert.sol`, v4-periphery `IV4Router.sol`, universal-router `IUniversalRouter.sol`, Permit2 `IAllowanceTransfer.sol` at the versions used in this plan; keep only error fragments.
2. Implement `decodeRevert(data, extraAbis)` with recursive WrappedError unwrapping.
3. Unit test with hand-encoded `WrappedError` wrapping a custom error, plus `V4TooLittleReceived`.
4. Build `TxResult` for success, simulation failure and on-chain failure.

## Todo

- [x] Error ABI list
- [x] `decodeRevert` with WrappedError unwrapping and tests
- [x] Swap event decoding and user delta computation
- [x] `TxResult` component, pasted hook ABI support

## Success Criteria

- The phase 6 intentional hook revert is shown as the hook's custom error name both in simulation and when force-sent.
- A successful fork swap shows the decoded Swap event with the same tick that phase 3 shows after refetch.
