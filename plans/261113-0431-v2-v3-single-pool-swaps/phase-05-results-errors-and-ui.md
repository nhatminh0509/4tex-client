---
phase: 5
title: "Phase 5: Results, errors and UI"
status: todo
priority: P1
effort: "5h"
dependencies: [4]
---

# Phase 5: Results, errors and UI

## Overview

Decode v2/v3 swap events and router errors in the result panel, and adapt the UI to the pool's version.

## Requirements

- [x] Swap events:
  - v3 pool: `Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)`. Note the sign is from the pool's side (positive = into the pool), the opposite of v4's swapper-side sign; display with an explicit label.
  - v2 pair: `Swap(address indexed sender, uint amount0In, uint amount1In, uint amount0Out, uint amount1Out, address indexed to)`.
  - Filter by the pool address.
- [x] User balance deltas: ERC20 via Transfer logs (existing); native via balance difference (existing); W deposits/withdrawals do not count as user transfers.
- [x] Known errors added: `V2TooLittleReceived()`, `V2TooMuchRequested()`, `V2InvalidPath()`, `V3TooLittleReceived()`, `V3TooMuchRequested()`, `V3InvalidSwap()`, `V3InvalidAmountOut()`, `V3InvalidCaller()`, `InsufficientETH()`, `InsufficientToken()`, plus v2 pair `UniswapV2: INSUFFICIENT_*` string reverts (already `Error(string)`). Take exact signatures from the universal-router source at commit 5aefc7e.
- [x] UI:
  - Pool strip: version tag (`v2`, `v3`, `v4`), fee, pool address (v2/v3) or PoolId (v4).
  - Settings: hookData and hook ABI shown only for v4.
  - Native/wrapped toggle next to the token pill when the pool holds the wrapped native.
  - Pool details: reserves (v2), tick/liquidity/fee (v3), existing v4 view.
  - Result panel: version-appropriate Swap event rows.

## Files to Create / Modify

- Modify: `src/v4/result.ts` → move shared parts to `src/pools/result.ts`; add v2/v3 event parsers
- Modify: `src/v4/errors.ts` (add errors), `src/v4/errors.test.ts`
- Modify: `src/components/pool-state.tsx`, `src/components/swap-form.tsx`, `src/components/tx-result.tsx`

## Implementation Steps

1. Add event ABIs and parsers; unit test sign conversion for v3.
2. Add error fragments and a decode test for one v2 and one v3 error.
3. Update the components by `PoolRef.version`.
4. Browser check on Base (no wallet): detect both pools, quotes show, settings hide hookData for v2/v3.

## Todo

- [x] v2/v3 Swap event parsing
- [x] Router v2/v3 errors
- [x] Version-aware UI
- [x] Browser check

## Success Criteria

- A v3 swap in the fork test shows amount0/amount1 with the user's perspective matching the actual balance deltas.
- No hookData field is rendered for v2/v3 pools (asserted in a component-free way: the settings component receives `version` and the fork-free browser check confirms).
