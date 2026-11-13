---
phase: 6
title: "Phase 6: Fork tests, docs and review"
status: todo
priority: P1
effort: "6h"
dependencies: [5]
---

# Phase 6: Fork tests, docs and review

## Overview

Prove every v2/v3 path end to end on the Base fork, keep the v4 tests green, document the change and get an independent review.

## Requirements

- [x] `tests/fork/v2-v3.fork.test.ts` using the real Base WETH/USDC v3 0.05% pool and v2 pair, through the app's own modules (`detectPool`, quotes, encoders, `buildExecute`, result parsers):
  1. Detection: v3 pool → `v3`/500; v2 pair → `v2`; USDC token address rejected as not a pool; an address whose `getPool` does not match rejected as non-factory (deploy a minimal contract exposing `token0/token1/fee/tickSpacing` on the fork, or use a v3 pool from a different factory if one exists on Base).
  2. v3 exact input ETH → USDC (wrap path), quote equals realized output, router holds no ETH or WETH afterwards.
  3. v3 exact output USDC → ETH (unwrap path) after Permit2 approvals.
  4. v3 exact output ETH → USDC returns unused WETH as ETH (router balances zero).
  5. v2 exact input WETH → USDC (wrapped token directly, Permit2).
  6. v2 exact output USDC → ETH (unwrap path).
- [x] The phase 1 layout spike remains as a test or is folded into the above.
- [x] Existing six v4 tests unchanged and passing.
- [x] README: v2/v3 support, paste-and-detect, native toggle, chains per version, out-of-scope items.
- [x] Independent code review (code-reviewer subagent) with fixes applied; findings summary recorded in `plan.md`.

## Files to Create / Modify

- Create: `tests/fork/v2-v3.fork.test.ts`
- Modify: `README.md`, `plan.md` (review summary), phase files (checkboxes)

## Implementation Steps

1. Write the tests; fund the fresh account with ETH via `anvil_setBalance` and with USDC by swapping on the fork first (no storage hacks).
2. Run `npm run test:fork`, `npm test`, `npm run typecheck`, `npm run build`.
3. Update README.
4. Run the review, fix findings, re-run affected checks.

## Todo

- [x] Six v2/v3 fork tests
- [x] All existing tests green
- [x] README updated
- [x] Review and fixes

## Success Criteria

- `npm run test:fork` passes 12+ tests (6 v4, 6+ v2/v3) and leaves port 8546 free.
- `npm test`, `npm run typecheck`, `npm run build` pass.
- Review has no unresolved High findings.
