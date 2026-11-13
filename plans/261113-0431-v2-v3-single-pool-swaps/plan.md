---
title: "Uniswap v2 and v3 single-pool swaps"
description: "Extend the v4 single-pool swap page so a pasted v2 or v3 pool address is detected, verified against the official Uniswap factory and swapped through the original Universal Router."
status: completed
priority: P1
effort: 4d
tags: [feature, frontend, web3, uniswap-v2, uniswap-v3]
blockedBy: [261113-0331-v4-single-pool-swap-page]
blocks: []
created: 2026-11-13
---

# Uniswap v2 and v3 single-pool swaps

## Overview

Extend the v4 single-pool swap page so a pasted v2 or v3 pool address is detected, verified against the official Uniswap factory and swapped through the original Universal Router. One input box takes either a 32-byte v4 PoolId or a 20-byte v2/v3 pool address. Approvals (Permit2), pre-send simulation, the swap card and the result panel are shared. Scope confirmed in the `ak-advise` session of 2026-11-13.

## Goals

| # | Goal | Priority |
|---|------|----------|
| 1 | Swap into one exact official v2 or v3 pool, same flow as v4 | P1 |
| 2 | Pay or receive native ETH (router wraps/unwraps) or use WETH directly on pools holding wrapped native | P1 |
| 3 | Keep v4 behaviour and its fork tests unchanged | P1 |

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Router layout proof and chain table](./phase-01-start.md) | Pending |
| 2 | [Pool detection and PoolRef](./phase-02-pool-detection-and-poolref.md) | Pending |
| 3 | [State and quotes](./phase-03-state-and-quotes.md) | Pending |
| 4 | [Swap encoding and native wrap](./phase-04-swap-encoding-and-native-wrap.md) | Pending |
| 5 | [Results, errors and UI](./phase-05-results-errors-and-ui.md) | Pending |
| 6 | [Fork tests, docs and review](./phase-06-fork-tests-docs-and-review.md) | Pending |

Phases run in order. Phase 1 is a gate: if the deployed router rejects the 5-field layout, stop and ask.

## Decisions (confirmed with the user)

- Purpose: test the team's own v2/v3 pools, like v4.
- Pool selection: paste-and-detect only (32 bytes = v4 PoolId, 20 bytes = v2/v3 pool address). No token-pair lookup for v2/v3.
- Only pools from the official Uniswap v2/v3 factories; anything else is rejected.
- Pools holding wrapped native: user chooses native (router wraps/unwraps) or the wrapped token directly.
- Same original Universal Router as v4; no V2Router02/SwapRouter.
- No plugin/registry layer: a `PoolRef` discriminated union and per-version modules (`src/v2`, `src/v3`, existing `src/v4`).

## Verified facts (sources read on 2026-11-13)

- Universal Router `Dispatcher.sol` at commit 5aefc7e (Nov 2024, the original router's generation): `V3_SWAP_EXACT_IN/OUT` (0x00/0x01) and `V2_SWAP_EXACT_IN/OUT` (0x08/0x09) take 5 fields `(address recipient, uint256 amount, uint256 limit, path, bool payerIsUser)`. v3 path is packed `bytes`; v2 path is decoded with `toAddressArray(3)`, so it is ABI-encoded as `address[]`. `main` has since added a 6th `uint256[]` field; do not use it.
- `WRAP_ETH` (0x0b) takes `(address recipient, uint256 amount)`; `UNWRAP_WETH` (0x0c) takes `(address recipient, uint256 amountMin)`; `SWEEP` (0x04) takes `(address token, address recipient, uint160 amountMin)`.
- v2 deployments (`content/protocols/v2/deployments.mdx`): Mainnet, Sepolia, Unichain, Arbitrum, Avalanche, BNB, Base, Optimism, Polygon, Zora, World Chain, Monad, X Layer, MegaETH, Tempo, Robinhood Chain.
- v3 deployments (`content/protocols/v3/deployments/*`): Arbitrum, Avalanche, Base, BNB, Celo, Ethereum, MegaETH, Monad, Optimism, Polygon, Robinhood Chain, Tempo, Unichain, World Chain, X Layer, Zora (plus testnets listed inside those pages). Each page lists UniswapV3Factory and QuoterV2.
- Ink and Soneium have neither v2 nor v3 in the docs.

## Extension trace

The shared boundary is "a selected pool the swap card can quote and swap". Contract kept stable: `PoolRef` (version, chainId, pool identifier, token0/token1 info, fee label) plus four per-version functions (detect, readState, quote, encodeSwap). Adding v2/v3 changes detection, state, quote and encode; approvals, simulation, the result panel shell and wallet code stay as they are. Phase 6 proves the claim by running the unchanged v4 fork tests next to the new v2/v3 ones.

## Out of scope

Forked DEX factories (PancakeSwap, Sushi, custom), multi-hop or routing, liquidity management, choosing v2/v3 pools by token pair, fee-on-transfer tokens.

## Success Criteria

- [ ] Phase 1 fork spike: real v2 and v3 swaps on a Base fork succeed with the 5-field layout.
- [ ] Pasting the Base WETH/USDC v3 0.05% pool shows `v3` and `0.05%`; pasting a v2 pair shows `v2` and `0.3%`; pasting an ERC20 or non-factory address is rejected with a clear message.
- [ ] `npm run test:fork` passes the 6 existing v4 tests plus at least 6 new v2/v3 tests.
- [ ] `npm test`, `npm run typecheck`, `npm run build` pass.

## Implementation notes (2026-11-13)

- Phase 1 gate passed: hand-built 5-field V3 and V2 swaps succeeded through the original router on a Base fork (`tests/fork/v2-v3-layout.fork.test.ts`).
- v3 is on 20 of the 22 chains, not 16: the Arbitrum, Base, Ethereum and Unichain v3 pages also list their Sepolia testnets.
- `wrappedNative` was read from `PositionManager.WETH9()` on all 22 chains. Celo (CELO is already an ERC20) and Tempo (native `USD`) get `nativeWrap: false`.
- Per-version code lives in `src/pools/swap.ts` (state, quote, router plan, Swap events) and `src/pools/pool-ref.ts` (PoolRef, detection) rather than separate state/quote/result files per phase; `src/v4/router.ts` now builds on `src/router/commands.ts` with byte-identical output (its unit tests unchanged).
- Native wrap with payNative always appends `UNWRAP_WETH(MSG_SENDER, 0)` (exact input too), so no wrapped native can stay in the router.
- v2 exact output can deliver slightly more than requested (the router's V2 module recomputes output from the pair balance); the fork test asserts at least the requested amount.
- The non-factory rejection test deploys `test-fork/src/FakeV3Pool.sol` on the fork.

## Implementation review (2026-11-13)

Independent review: `plans/reports/code-reviewer-261113-1200-v2-v3-review.md`. Swap logic, native wrap/unwrap, factory verification, quote math and v4 byte-identical output were confirmed correct. Fixed: on Sepolia the router's v2 factory differs from the one in Uniswap's docs, so a docs-factory pair would be quoted but swapped in another pair; v2 is now not offered on Sepolia (15 v2 chains, v3 unchanged at 20). Also fixed: stale "v4 only" intro text, duplicated swappable check, Tempo/Celo `wrappedNative` comment. Not changed: two fork paths are not covered (v2 pay-native, exact-input receive-native; reviewed by reading only); a hand-entered limit keeps its text when direction or mode flips; v2/v3 recent-pool entries would break a rollback to the previous build.

**Decision for the user:** to restore v2 on Sepolia, set `v2Factory` to the router's own factory (`0xB7f907f7A9eBC822a80BD25E224be42Ce0A698A0`, matches upstream `DeploySepolia.s.sol`) instead of the docs address; this departs from "addresses from Uniswap docs".

## Validation Log

### Session 1 (2026-11-13)

- Verified: 5-field V2/V3 router layout and v2 `address[]` path at commit 5aefc7e; WRAP_ETH/UNWRAP_WETH/SWEEP inputs; v2/v3 deployment chain lists and v3 factory/QuoterV2 per chain from Uniswap docs.
- Unverified until phase 1 runs: that the deployed original router on Base accepts that layout (the phase 1 spike is the gate), and `WETH9()` on Robinhood Chain and Tempo.
- No open decisions: purpose, paste-and-detect, official factory only and native/wrapped choice were confirmed by the user in the advise session, so no extra questions were asked.

## Open items

- Fee-on-transfer tokens are out of scope; a team token with a transfer tax may fail exact-output swaps or receive less on exact input.
