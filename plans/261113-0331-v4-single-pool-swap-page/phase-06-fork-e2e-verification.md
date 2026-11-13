---
phase: 6
title: "Phase 6: Fork end-to-end verification"
status: todo
priority: P1
effort: "1d"
dependencies: [5]
---

# Phase 6: Fork end-to-end verification

## Overview

Prove the whole flow on an anvil fork of Base against a hooked pool deployed by the test itself, using the app's own lookup, encoding and decoding modules.

## Implementation notes (2026-11-13)

- Setup runs in TypeScript (`tests/fork/setup-fork.ts`) instead of `Setup.s.sol`: Forge only compiles `TestHook` and the v4-core/solmate helpers (`test-fork/src/Helpers.sol`). The hook's runtime code is placed at `0x…c0c0` (flag bits 0x00C0) with `anvil_setCode` instead of CREATE2 mining, and liquidity goes through v4-core's `PoolModifyLiquidityTest`. No `pools.json`; the test gets the keys from the setup function.
- The tests use a freshly generated account: anvil's default accounts carry EIP-7702 delegations on Base mainnet to sweeper contracts, which made the exact-output ETH refund vanish on the fork.
- The Initialize-log scan in the tests starts at the fork block (pools are created after it) to avoid replaying Base history through the upstream RPC.

## Requirements

- [x] `test-fork/` Foundry project (forge-std and v4-core as git-submodule or `forge install` dependencies) with:
  - `TestHook.sol`: beforeSwap and afterSwap enabled; beforeSwap reverts with `error Blocked()` when hookData equals `0xdead`, and otherwise emits an event carrying the hookData.
  - `Setup.s.sol`: mine a hook address with the right flag bits (HookMiner via CREATE2), deploy TestHook, deploy two test ERC20s, initialize two pools on the forked Base PoolManager directly (ETH/TKA and TKA/TKB with the hook), add liquidity through a small unlock-callback helper (not PositionManager), and fund the default anvil account. Write the resulting PoolKeys and PoolIds to `test-fork/out/pools.json`.
- [x] `scripts/fork.sh`: start `anvil --fork-url $FORK_RPC_URL --chain-id 8453 --port 8546` (fixed port; stop an existing listener started by this script first), run `Setup.s.sol`, then run vitest with `vitest.fork.config.ts`. Stop anvil on exit with a trap.
- [x] `tests/fork/swap.fork.test.ts` (viem test + wallet client against port 8546, default anvil key) covering:
  1. `poolKeyFromId` resolves both pools through the Initialize-log fallback and the hash matches.
  2. Exact input ETH → TKA with hookData `0x1234` succeeds; Swap event decoded; user TKA balance increases by at least amountOutMinimum.
  3. Exact output ETH → TKA succeeds and leftover ETH is swept back (user ETH spent ≤ amountInMaximum plus gas, router ETH balance is 0 after).
  4. Exact input TKA → TKB through the full approval sequence (ERC20 to Permit2, Permit2 to router).
  5. Exact output TKB → TKA.
  6. hookData `0xdead`: simulation fails and `decodeRevert`, given TestHook's ABI from `test-fork/out/` as `extraAbis`, returns `Blocked` with the hook as WrappedError target.
- [x] `npm run test:fork` runs `scripts/fork.sh`. It needs `FORK_RPC_URL` (any Base RPC); document it in `.env.example`.
- [x] Manual checklist in `README.md`: connect MetaMask to the anvil fork (chain 8453, RPC `http://127.0.0.1:8546`), run one swap in the UI; connect WalletConnect on a phone against a real testnet (needs `VITE_WC_PROJECT_ID`).

## Files to Create

- `test-fork/foundry.toml`, `test-fork/src/TestHook.sol`, `test-fork/script/Setup.s.sol`
- `scripts/fork.sh`, `vitest.fork.config.ts`, `tests/fork/swap.fork.test.ts`
- `README.md` (setup, env variables, scripts, manual checks)

## Implementation Steps

1. Initialize the Foundry project and dependencies; build TestHook and the liquidity helper.
2. Write Setup.s.sol and confirm `pools.json` output against a running fork.
3. Write `fork.sh` with process cleanup.
4. Write the six fork tests, importing `src/v4/*` modules directly.
5. Run `npm run test:fork` until green; then do the manual MetaMask check on the fork.

## Todo

- [x] TestHook and liquidity helper
- [x] Setup (in TypeScript, see implementation notes)
- [x] fork.sh with fixed port and trap cleanup
- [x] Six fork tests
- [x] README with manual checks
- [ ] Manual MetaMask swap on the fork; WalletConnect check once the projectId is available

## Success Criteria

- `npm run test:fork` passes all six cases.
- `npm run typecheck`, `npm run build`, `npm test` still pass.
- No anvil process remains after the script exits (`lsof -i :8546` is empty).

## Risks

- Forking Base needs an RPC that serves historical state; a free public RPC may rate-limit. The script reads `FORK_RPC_URL` so the user can supply one.
- The deployed original Universal Router on Base must accept the pre-`minHopPriceX36` struct; test 2 is the first empirical check of that and is the stop condition named in phase 4.
