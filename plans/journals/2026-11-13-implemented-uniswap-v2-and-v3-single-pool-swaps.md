---
title: Implemented Uniswap v2 and v3 single-pool swaps
date: 2026-11-13
summary: "v2/v3 swaps work on Base fork; review found Sepolia v2 factory mismatch, v2 disabled there"
---

# Implemented Uniswap v2 and v3 single-pool swaps

## What happened

Implemented `plans/261113-0431-v2-v3-single-pool-swaps`. Pasting a 20-byte address detects a v2 or v3 pool, verifies it against the official factory, and swaps through the original Universal Router, with a native/wrapped toggle. 40 unit tests, 15 Base-fork tests and the build pass.

## Findings

- The original router accepts the 5-field V2/V3 inputs, proven by real swaps on a Base fork before any UI was built.
- Exact-output v2 can deliver slightly more than requested because the router's v2 module recomputes output from the pair balance.
- v3 is on 20 chains, not 16: some v3 doc pages also list a Sepolia column.
- The Sepolia router uses a different v2 factory than Uniswap's docs list. Pasting a docs-factory pair would show its quote but swap in another pair. v2 is disabled on Sepolia until the user chooses the router's factory.
- Fork-test funding: anvil default accounts carry EIP-7702 sweepers on Base, so tests use a fresh account.

## Next steps

Decide whether to enable v2 on Sepolia with the router's factory. Cover v2 pay-native and exact-input receive-native on the fork. Nothing from this work is committed yet.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
