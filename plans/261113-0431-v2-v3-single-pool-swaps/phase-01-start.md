---
phase: 1
title: "Phase 1: Router layout proof and chain table"
status: todo
priority: P1
effort: "5h"
dependencies: []
---

# Phase 1: Router layout proof and chain table

## Overview

Prove on a Base fork that the original Universal Router accepts the 5-field V2/V3 swap layout, then extend `src/v4/chains.ts` with the v2/v3 contract addresses and the wrapped native token.

## Requirements

- [x] A throwaway-free spike: a fork test (kept as the first v2/v3 fork test) that swaps 0.01 WETH → USDC through the Base WETH/USDC v3 0.05% pool and through the Base WETH/USDC v2 pair using hand-built inputs, `payerIsUser = true`, after Permit2 approvals. Both must succeed. Gate: if either reverts with a decode or layout error, stop and ask (plan stop condition).
- [x] `V4Chain` gains optional fields `v2Factory`, `v3Factory`, `v3QuoterV2` and required `wrappedNative`, all checksummed.
- [x] Addresses copied from `content/protocols/v2/deployments.mdx` and `content/protocols/v3/deployments/v3-*-deployments.mdx` of `Uniswap/docs`, only for the 22 existing chains. Chains without a version leave the field undefined.
- [x] `wrappedNative` comes from `PositionManager.WETH9()` read on each chain (the v4 PositionManager is in the table for all 22 chains), cross-checked against the docs' "Wrapped Native Token" section where present. Record the source in a comment.

## Files to Create / Modify

- Modify: `src/v4/chains.ts` (rename nothing; add fields and values)
- Modify: `src/v4/chains.test.ts` (new fields valid, v2/v3 present exactly on the documented chains)
- Create: `tests/fork/v2-v3-layout.fork.test.ts`

## Implementation Steps

1. Find the Base WETH/USDC v3 0.05% pool (`factory.getPool(WETH, USDC, 500)`) and the v2 pair (`factory.getPair`) on Base; pin both addresses in the test.
2. Write the spike test against `FORK_ANVIL_URL`, reusing `tests/fork/setup-fork.ts`'s client and fresh account (fund WETH by wrapping ETH via `WETH.deposit`).
3. Encode inputs per the verified layout: v3 `(address, uint256, uint256, bytes, bool)` with packed path `tokenIn ‖ uint24 fee ‖ tokenOut`; v2 `(address, uint256, uint256, address[], bool)`.
4. Run `npm run test:fork`. If green, continue; if not, stop.
5. Add the chain fields: write a small one-off script in the scratchpad (not committed) that parses the docs and calls `WETH9()` per chain, then paste the result into `chains.ts`.

## Todo

- [x] v2/v3 layout spike green on Base fork
- [x] `chains.ts` fields and values for 22 chains
- [x] `chains.test.ts` updated

## Success Criteria

- Both spike swaps succeed and the user's USDC balance increases by at least the minimum out.
- `npm test` passes; `chains.test.ts` asserts v2 exists on the 16 documented chains and v3 on 20 (16 mainnets plus Sepolia, Base Sepolia, Arbitrum Sepolia and Unichain Sepolia, which the v3 pages list in a second column), and neither on Ink or Soneium. <!-- Updated: implementation 2026-11-13 - v3 count corrected from 16 to 20 -->

## Risks

- Robinhood Chain and Tempo RPCs may not answer `WETH9()`; then take the address from the docs and note it.
- Tempo's native currency is `USD` in viem; if `WETH9()` returns a token that is not a wrap of the native coin, disable the native option there and note it.
