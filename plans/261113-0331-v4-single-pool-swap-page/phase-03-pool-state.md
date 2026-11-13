---
phase: 3
title: "Phase 3: Pool state"
status: todo
priority: P1
effort: "3h"
dependencies: [2]
---

# Phase 3: Pool state

## Overview

Show the selected pool's live state from StateView and the hook's permissions, and refresh it after every swap.

## Requirements

- [x] Read `StateView.getSlot0(poolId)` → sqrtPriceX96, tick, protocolFee, lpFee; and `StateView.getLiquidity(poolId)`.
- [x] If `sqrtPriceX96 == 0`, mark the pool "not initialized" and disable the swap form.
- [x] Show human price of currency1 per currency0 adjusted for decimals, plus raw values.
- [x] LP fee: when `PoolKey.fee == 0x800000`, label it "dynamic" and show the current `lpFee` from slot0; otherwise show the static fee. Show protocolFee too.
- [x] Hook permissions decoded from the low 14 bits of the hooks address (names from `Hooks.sol`); address 0 shows "no hook".
- [x] Expose a `refetch` the swap phase calls after a receipt.

## Files to Create

- `src/v4/state-view.ts` (ABI fragment + read helpers)
- `src/v4/hook-flags.ts` and `src/v4/hook-flags.test.ts`
- `src/components/pool-state.tsx`

## Implementation Steps

1. Add StateView ABI fragments for `getSlot0` and `getLiquidity`.
2. Implement `hookPermissions(address)` returning the enabled flag names, bit 13 BEFORE_INITIALIZE down to bit 0 AFTER_REMOVE_LIQUIDITY_RETURNS_DELTA.
3. Build `PoolState` with four metric tiles and the permission list, using `useReadContracts` keyed on chainId and poolId.
4. Unit test `hookPermissions` on hand-built addresses (for example `0x…00C0` gives BEFORE_SWAP and AFTER_SWAP).

## Todo

- [x] StateView reads
- [x] Hook permission decoder and tests
- [x] `PoolState` component with refetch

## Success Criteria

- For a known Base pool the tick and liquidity match the values shown on a block explorer's read of StateView at the same block.
- After a fork swap in phase 6 the tick shown changes and matches the Swap event's tick.
