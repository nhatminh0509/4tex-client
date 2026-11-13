---
phase: 2
title: "Phase 2: Pool detection and PoolRef"
status: todo
priority: P1
effort: "6h"
dependencies: [1]
---

# Phase 2: Pool detection and PoolRef

## Overview

Replace the v4-only `SelectedPool` with a `PoolRef` union and detect what the pasted string is: a v4 PoolId, a v3 pool or a v2 pair, verified against the official factory.

## Requirements

- [x] `PoolRef = V4PoolRef | V3PoolRef | V2PoolRef` with shared fields `version`, `chainId`, `id` (PoolId hex for v4, pool address for v2/v3), `token0`, `token1` (TokenInfo), `feeLabel`, `source`; v4 keeps `key: PoolKey`; v3 adds `fee` and `tickSpacing`; v2 has a fixed fee of 3000 pips.
- [x] Detection:
  - 66-char hex → existing v4 lookup.
  - 42-char hex → `multicall` with `allowFailure: true` of `token0()`, `token1()`, `fee()`, `tickSpacing()`, `getReserves()`. `fee`+`tickSpacing` succeed → v3; `getReserves` succeeds and `fee` fails → v2; otherwise reject "This address is not a Uniswap v2 or v3 pool".
  - Factory check: v3 `getPool(token0, token1, fee)`, v2 `getPair(token0, token1)` must equal the pasted address (case-insensitive); else reject "This pool was not created by the official Uniswap v3 (or v2) factory on <chain>".
  - Chain without that version's factory → reject "Uniswap v3 (or v2) is not deployed on <chain>".
- [x] The Pool key tab stays v4-only and is labelled "v4 pool key".
- [x] Recent pools store `{ version, id, label }` per chain and keep reading old v4 entries (`{ key }`) without crashing.

## Files to Create / Modify

- Create: `src/pools/pool-ref.ts` (types, `detectPool(client, chain, input)`)
- Create: `src/v2/pair.ts`, `src/v3/pool.ts` (ABI fragments + `readV2Pair`, `readV3Pool`)
- Create: `src/pools/pool-ref.test.ts` (input classification, error messages)
- Modify: `src/components/pool-picker.tsx`, `src/lib/recent-pools.ts`, `src/App.tsx`, all components importing `SelectedPool`

## Implementation Steps

1. Define `PoolRef` and move the v4 path of `pool-picker.tsx` into `detectPool`.
2. Add v2/v3 readers and the factory check.
3. Update the picker: one "Pool ID or pool address" input with placeholder showing both forms; "v4 pool key" tab unchanged.
4. Migrate recent pools: entries without `version` are treated as v4.
5. Unit tests: classify 66/42/other lengths; reject messages chosen correctly from mocked multicall results.

## Todo

- [x] `PoolRef` union and `detectPool`
- [x] v2/v3 readers and factory verification
- [x] Picker and recent pools updated
- [x] Unit tests

## Success Criteria

- On Base (manually in the browser), the WETH/USDC v3 pool and v2 pair are detected with the right version and fee; an ERC20 address (USDC) is rejected as "not a pool".
- Existing v4 PoolId lookup still works (v4 fork test 1 still passes in phase 6).
