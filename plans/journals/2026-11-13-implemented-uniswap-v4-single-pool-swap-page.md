---
title: Implemented Uniswap v4 single-pool swap page
date: 2026-11-13
summary: "Page, unit and Base-fork tests pass; review fixes applied; manual wallet checks pending"
---

# Implemented Uniswap v4 single-pool swap page

## What happened

Implemented `plans/261113-0331-v4-single-pool-swap-page`: a Vite + React + wagmi/viem page that swaps on one exact Uniswap v4 pool through the original Universal Router on 22 chains. 23 unit tests and 6 Base-fork end-to-end tests pass (`npm test`, `npm run test:fork`), and the build succeeds.

## Findings

- The original Universal Router accepts the 5-field single-swap struct (without `minHopPriceX36`). This is now proven by real swaps on a Base fork.
- viem caches `getBlockNumber` for the polling interval. Pinning reads to it returned pool state from before a swap that had just landed. Fixed with `cacheTime: 0`.
- anvil's default accounts carry EIP-7702 delegations on Base mainnet to sweeper contracts. On a fork, ETH refunded to them was forwarded away. The tests now use a freshly generated account.
- `TAKE_ALL(currency, amountOut)` already makes an exact-output underfill revert. The planned underfill warning was wrong and was removed.
- `.env` got corrupted (one line appended twice without a newline) when writing it through the privacy hook's approval path. The result was HTTP 401 from QuickNode. The file was rewritten whole.
- Public RPCs keep no history at the PoolManager deploy blocks of Arbitrum, BSC and Arbitrum Sepolia. Those blocks are recorded as not re-verified, and Robinhood scans from genesis.

## Review

The independent review found a stale-quote race, undecoded Quoter reverts, "Send anyway" bypassing blockers, and missing SWEEP for native exact input, among others. All of these are fixed and covered where testable.

## Next steps

Manual MetaMask swap on a fork and a WalletConnect swap from a phone. Nothing has been committed yet.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
