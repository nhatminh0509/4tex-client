---
phase: 3
title: "Phase 3: State and quotes"
status: todo
priority: P1
effort: "5h"
dependencies: [2]
---

# Phase 3: State and quotes

## Overview

Read v2/v3 pool state for the pool panel and quote exact-input and exact-output swaps for each version.

## Requirements

- [x] v3 state: `slot0()` (sqrtPriceX96, tick), `liquidity()`, `fee()`; price via the existing `priceFromSqrt`.
- [x] v2 state: `getReserves()` (reserve0, reserve1), price = reserve1/reserve0 adjusted for decimals.
- [x] A per-version `readPoolState` returning a shared shape for the panel (price, plus version-specific metrics), refetched after a swap with `cacheTime: 0` block reads as v4 does.
- [x] v3 quote: QuoterV2 `quoteExactInputSingle((tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96 = 0))` and `quoteExactOutputSingle((tokenIn, tokenOut, amount, fee, 0))` via `simulateContract`; take `amountOut`/`amountIn` and `gasEstimate`.
- [x] v2 quote: Uniswap v2 formulas with 997/1000 fee: `getAmountOut = in*997*rOut / (rIn*1000 + in*997)`, `getAmountIn = rIn*out*1000 / ((rOut-out)*997) + 1`; reject exact output ≥ reserve with "Not enough liquidity in this pair".
- [x] `useQuote` dispatches by `PoolRef.version` and keeps the input-tagging that prevents stale quotes.

## Files to Create / Modify

- Create: `src/v3/quote.ts`, `src/v2/quote.ts`, `src/v2/quote.test.ts`
- Modify: `src/v2/pair.ts`, `src/v3/pool.ts` (state readers), `src/hooks/use-quote.ts`, `src/components/pool-state.tsx`, `src/v4/chains.ts` consumers

## Implementation Steps

1. Add state readers and a `PoolState` union for the panel.
2. Add v3 QuoterV2 ABI fragment and quote function.
3. Add v2 math with bigint and unit tests against known values (for example the Uniswap v2 library test vectors: in 1e18 with reserves 1e21/1e21 → 996006981039903216).
4. Make `useQuote` take a `PoolRef`; keep v4 path untouched.
5. Update the pool panel to show reserves for v2 and tick/liquidity for v3.

## Todo

- [x] v2/v3 state readers
- [x] v3 QuoterV2 quotes
- [x] v2 reserve math with tests
- [x] `useQuote` and pool panel by version

## Success Criteria

- `npm test` includes v2 math tests and passes.
- In phase 6, a v2 and a v3 quote on the fork match the realized swap output exactly for exact input (no other trades on the fork in between).
