---
title: Plan for Uniswap v4 single-pool swap page
date: 2026-11-13
summary: Six-phase plan; original Universal Router needs pre-2026 v4 swap structs
---

# Plan for Uniswap v4 single-pool swap page

## What happened

Planned a Vite + React + wagmi/viem page that swaps on one user-specified Uniswap v4 pool through the Universal Router, for testing team pools and hooks. Plan: `plans/261113-0331-v4-single-pool-swap-page/` (6 phases: scaffold and chains, pool selection, pool state, swap execution, result and revert decoding, fork end-to-end verification).

## Findings

- v4-periphery `main` added `minHopPriceX36` to `ExactInputSingleParams` and `ExactOutputSingleParams` in March 2026. The original Universal Router predates that, so the plan encodes the older 5-field structs (verified at commit 2827167). Fork test 2 is the first empirical check.
- Uniswap's deployments doc lists two Universal Routers per chain: the original on all 24 chains, 2.1.1 on 14 mainnets.
- The original router lacks the newer `V4ExactOutputUnfilled` guard, so the page must check exact-output underfill itself.
- Action bytes (0x06, 0x08, 0x0c, 0x0f) and router commands (V4_SWAP 0x10, SWEEP 0x04) were confirmed from source.
- All 22 target chains are in `viem/chains` 2.57.19; no `defineChain` needed.

## Decisions

- Original Universal Router only.
- 22 chains: the deployments list minus interop-alpha-0 and interop-alpha-1.
- End-to-end tests deploy their own hook on an anvil fork of Base.

## Next steps

Implement with `/ak-cook plans/261113-0331-v4-single-pool-swap-page/plan.md`. The user still needs to supply `VITE_WC_PROJECT_ID` for the WalletConnect check.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
