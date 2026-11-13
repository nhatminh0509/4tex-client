---
phase: 2
title: "Phase 2: Pool selection"
status: todo
priority: P1
effort: "5h"
dependencies: [1]
---

# Phase 2: Pool selection

## Overview

Let the user pick the pool by entering the five PoolKey fields or pasting a PoolId, resolve and verify it, and remember recent pools per chain.

## Requirements

- [x] PoolKey inputs: currency0, currency1, fee, tickSpacing, hooks. Validate currency0 < currency1 (numeric order), fee ≤ 1_000_000 or exactly 0x800000 (dynamic), tickSpacing 1..32767.
- [x] PoolId input (bytes32). Lookup order:
  1. `PositionManager.poolKeys(slice(poolId, 0, 25))`. A result whose `tickSpacing == 0` means "not found".
  2. Fallback: `getLogs` on PoolManager for `Initialize` with `topics[1] = poolId`, from `poolManagerDeployBlock` to latest, in chunks (start at 50_000 blocks, halve on RPC range errors, show progress).
- [x] Always recompute `keccak256(abi.encode(PoolKey))` and require it to equal the PoolId (for PoolKey input, display the computed PoolId).
- [x] Recent pools in `localStorage` keyed by chainId, max 20, with token symbols as label. Wrap every access in try/catch.
- [x] Token metadata: native (address 0) is the chain's native symbol with 18 decimals; ERC20 reads `symbol` and `decimals` via multicall.

## Files to Create

- `src/v4/abi.ts` (minimal ABIs: PositionManager.poolKeys, PoolManager Initialize and Swap events, ERC20 symbol/decimals/balanceOf/allowance/approve)
- `src/v4/pool-key.ts` (types, validation, `poolIdOf`, `poolKeyFromId`)
- `src/lib/recent-pools.ts`
- `src/components/pool-picker.tsx`
- `src/v4/pool-key.test.ts`

## Implementation Steps

1. Define `PoolKey` type and `encodeAbiParameters` layout `(address,address,uint24,int24,address)` for `poolIdOf`.
2. Implement `poolKeyFromId(client, chain, poolId)` with the two-step lookup and hash re-verification; return which method found it.
3. Build `PoolPicker` with two tabs (PoolId / PoolKey), a "Load" button, the recent pools chips, and an inline error for "pool not found" or "hash mismatch".
4. Unit tests: `poolIdOf` against a known pool (take one PoolId and PoolKey pair from Base mainnet via the PositionManager call during implementation and pin it in the test), validation edge cases, and `slice` to 25 bytes.

## Todo

- [x] Minimal ABIs
- [x] `poolIdOf`, validation, `poolKeyFromId` with fallback and chunked logs
- [x] `PoolPicker` UI with both input modes
- [x] Recent pools in localStorage
- [x] Unit tests

## Success Criteria

- Pasting a known Base PoolId of a pool with PositionManager positions resolves through method 1.
- The fork test in phase 6 resolves a fresh pool (no PositionManager mint) through method 2.
- A wrong PoolKey shows a mismatch or "not initialized" error, not a crash.

## Risks

- Public RPCs cap `eth_getLogs` ranges; the halving loop handles it but can be slow on chains with many blocks. Show the scanned range so the user can set `VITE_RPC_<id>` if needed.
