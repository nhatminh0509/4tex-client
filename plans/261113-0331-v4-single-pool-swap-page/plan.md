---
title: "Uniswap v4 single-pool swap page"
description: "A Vite + React + wagmi/viem page that swaps on exactly one user-specified Uniswap v4 pool via the original Universal Router, for testing team pools and hooks."
status: in-progress
priority: P1
effort: 4d
tags: [feature, frontend, web3, uniswap-v4]
blockedBy: []
blocks: []
created: 2026-11-13
---

# Uniswap v4 single-pool swap page

## Overview

A Vite + React + wagmi/viem page that swaps on exactly one user-specified Uniswap v4 pool via the original Universal Router, for testing team pools and hooks. The user connects MetaMask or WalletConnect, picks a pool by PoolKey or PoolId, sees the pool state, quotes and swaps (exact input or exact output, with hookData), and reads a decoded result or revert. The scope comes from the confirmed `ak-advise` session of 2026-11-13.

## Goals

| # | Goal | Priority |
|---|------|----------|
| 1 | Swap into one exact v4 PoolKey through the same Universal Router path that real users take | P1 |
| 2 | Make hook behaviour visible: pool state before and after, decoded Swap event, decoded hook reverts | P1 |
| 3 | Work on every chain in Uniswap's v4 deployments list except the interop-alpha devnets | P1 |

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Project scaffold, chains and wallets](./phase-01-start.md) | Pending |
| 2 | [Pool selection](./phase-02-pool-selection.md) | Pending |
| 3 | [Pool state](./phase-03-pool-state.md) | Pending |
| 4 | [Swap execution](./phase-04-swap-execution.md) | Pending |
| 5 | [Result and revert decoding](./phase-05-result-and-revert-decoding.md) | Pending |
| 6 | [Fork end-to-end verification](./phase-06-fork-e2e-verification.md) | Pending |

Phases run in order: 2 to 5 each build on the previous phase's state, and 6 verifies all of them.

## Decisions (confirmed with the user)

- Stack: Vite + React + TypeScript + wagmi 3 + viem 2 + @tanstack/react-query. No Uniswap SDK packages; ABIs are hand-written and minimal.
- Router: only the original "Universal Router" address per chain (not 2.1.1). It uses the pre-March-2026 v4-periphery structs **without** `minHopPriceX36`.
- Chains: the 22 chains in `content/protocols/v4/deployments.mdx` of `Uniswap/docs` minus interop-alpha-0 and interop-alpha-1. All 22 exist in `viem/chains` 2.57.19.
- PoolId lookup: `PositionManager.poolKeys(slice(poolId, 0, 25))`, falling back to `PoolManager` `Initialize` logs, always re-verified by hashing.
- Approvals: on-chain ERC20 `approve` to Permit2, then `Permit2.approve(token, router, amount, expiration)`. Native ETH skips both.
- Fork tests deploy their own test hook on an anvil fork of Base (Foundry 1.7.1 is installed).
- UI language: English. Hosting and deploy are out of scope.

## Verified facts (sources read on 2026-11-13)

- `Actions.sol` (v4-periphery main): SWAP_EXACT_IN_SINGLE 0x06, SWAP_EXACT_OUT_SINGLE 0x08, SETTLE_ALL 0x0c, TAKE_ALL 0x0f.
- `Commands.sol` (universal-router main): SWEEP 0x04, V4_SWAP 0x10.
- `IV4Router.sol` at commit 2827167 (before the March 2026 change): ExactInputSingleParams is (poolKey, zeroForOne, amountIn, amountOutMinimum, hookData), and the exact-output struct mirrors it.
- `CustomRevert.sol`: `error WrappedError(address target, bytes4 selector, bytes reason, bytes details)`.
- Hook permission flags are the low 14 bits of the hook address (`Hooks.sol`, BEFORE_INITIALIZE at bit 13 down to AFTER_REMOVE_LIQUIDITY_RETURNS_DELTA at bit 0).

## Out of scope

Uniswap v3/v2, multi-hop or routing, liquidity management UI, custom or test routers, Universal Router 2.1.1, backend, hosting/deploy, Vietnamese UI.

## Success Criteria

- [ ] `npm run build` and `npm run typecheck` pass; `npm test` passes the unit tests.
- [ ] `npm run test:fork` passes: exact-input and exact-output swaps on the forked hooked pool, both with native ETH and an ERC20 as input, with non-empty hookData, plus one intentional hook revert decoded to its custom error name.
- [ ] A PoolId of a pool never minted through PositionManager resolves to the correct PoolKey via the Initialize-log fallback.
- [ ] MetaMask and WalletConnect (QR on a phone) both connect and switch chains (manual check, needs `VITE_WC_PROJECT_ID`).

## Validation Log

### Session 1 (2026-11-13)

- Verification results: verified 6 (action bytes, command bytes, pre-2026 router structs, WrappedError, hook flags, 22 chains in viem 2.57.19), failed 0, unverified 1 (that the deployed original router on each chain accepts the pre-`minHopPriceX36` struct; fork test 2 checks it on Base).
- Q: Which Universal Router? A: The original one only.
- Q: Which chains? A: All in the deployments doc except interop-alpha-0 and interop-alpha-1.
- Q: Where does the fork test's hooked pool come from? A: Deploy our own test hook on the fork.
- Sweep: file names switched to kebab-case per the project rules; hook ABI input made consistent between phases 5 and 6.

## Implementation review (2026-11-13)

Independent review: `plans/reports/code-reviewer-261113-1100-v4-swap-page-review.md`. Fixed: a stale quote could set the limit for newer inputs (quotes are now tagged with their inputs); Quoter reverts were not decoded and blocked hook pools (decoded, plus a manual limit); "Send anyway" ignored blockers; native exact input did not sweep leftover ETH; a late pool lookup could apply to a new chain; the result used the form's current direction; approvals did not block while loading; USDT-style allowance reset; reverted approvals and failed follow-up reads were silent; the wrong underfill warning; log-scan chunks never re-widened; fork.sh quoting, readiness and PID checks. Also fixed during verification: pool state read a cached block number after a swap. Not changed: the fork URL is visible to local `ps` (anvil has no env form); the balance check ignores gas for native input; the log scan cannot be cancelled.

## Open items

- `VITE_WC_PROJECT_ID` is set in the git-ignored `.env` at the repo root (provided 2026-11-13). Phase 1 must keep `.env` in `.gitignore` when the Vite scaffold rewrites it, and must not overwrite `.env`.
- `FORK_RPC_URL` (a private Base RPC containing an access token) is set in the same `.env`. `scripts/fork.sh` must load it from `.env` and never echo it to logs or test output.
