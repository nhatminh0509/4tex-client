---
title: Plan for Uniswap v2 and v3 single-pool swaps
date: 2026-11-13
summary: "Six-phase plan; deployed router uses 5-field V2/V3 inputs, main added a sixth"
---

# Plan for Uniswap v2 and v3 single-pool swaps

## What happened

Planned v2/v3 support for the single-pool swap page: `plans/261113-0431-v2-v3-single-pool-swaps` (6 phases). Scope was confirmed with the user in an advise session: test team pools, paste-and-detect (32 bytes = v4 PoolId, 20 bytes = v2/v3 pool), official Uniswap factories only, choice of native or wrapped token, same Universal Router.

## Findings

- universal-router `main` added a sixth `uint256[]` field to V2/V3 swap inputs. At commit 5aefc7e (the original router's generation) they take 5 fields. Same trap as `minHopPriceX36` in v4, so phase 1 is a fork-swap gate.
- The V2 path is decoded with `toAddressArray(3)`, so it must be ABI-encoded as `address[]` even though the source comment says `bytes`.
- Docs list v2 on 16 and v3 on 16 of the 22 chains. Ink and Soneium have neither.
- Wrapped native will be read from the v4 `PositionManager.WETH9()` instead of hardcoding WBNB/WPOL/WAVAX.

## Next steps

Implement with `/ak-cook plans/261113-0431-v2-v3-single-pool-swaps/plan.md`, starting with the phase 1 layout spike on the Base fork.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
