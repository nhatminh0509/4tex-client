# Code Review: Uniswap v2/v3 single-pool swaps

Date: 2026-11-13. Branch `feat/v4-single-pool-swap-page`, uncommitted tree. Plan: `plans/261113-0431-v2-v3-single-pool-swaps/`.

## Scope
- New: `src/pools/{pool-ref,swap}.ts`, `src/v2/*`, `src/v3/*`, `src/router/commands.ts`, `tests/fork/v2-v3*.ts`, `test-fork/src/FakeV3Pool.sol`
- Modified: `src/v4/{chains,router,execute,errors,quote}.ts`, `src/components/*`, `src/hooks/use-quote.ts`, `src/lib/recent-pools.ts`, `src/App.tsx`, `tests/fork/setup-fork.ts`
- Checks I ran: `vitest` 40/40 pass, `tsc --noEmit` clean. There is no ESLint config, so lint was not run. Fork tests were not re-run; the coordinator's 15/15 result is accepted as given.
- Extra checks against live chains:
  - Compared the deployed original Universal Router bytecode on every v2/v3 chain with the configured factories and wrappedNative. The router stores these as immutables, which appear inline in the bytecode.
  - Checked the v2 pair init code hash against `allPairs(0)` on all 16 v2 chains.
  - Checked `QuoterV2.factory()` and `WETH9()` on all 20 v3 chains.
  - Ran an old-vs-new `encodeV4Swap` byte comparison over 16 cases.

## Overall Assessment
The command sequences, value handling, native wrap/unwrap, Permit2 approvals, Swap event signs and v2 math are correct. v4 encoding is byte-identical. One real defect: the chain table on Sepolia does not match what the router actually uses. The rest are low-severity items.

## Critical Issues
None.

## High Priority

### H1. Sepolia v2 factory differs from the factory the router uses, so swaps go to a different pair
- `src/v4/chains.ts` (sepolia entry) sets `v2Factory: '0xF62c03E08ada871A0bEb309762E260a7a6a880E6'`. This is the factory from the docs, and `detectPool` (`src/pools/pool-ref.ts:93-95`) checks pasted pairs against it.
- The original router on Sepolia (`0x3A9D48AB…F98b`) has `0xB7f907f7A9eBC822a80BD25E224be42Ce0A698A0` baked in as its v2 factory. I confirmed this from the on-chain bytecode, and it matches `script/deployParameters/DeploySepolia.s.sol` upstream. `0xF62c03…` does not appear in the router code. Both factories are live (18667 and 1091 pairs).
- What goes wrong: a user pastes a v2 pair from `0xF62c03…`. The UI shows that pair's reserves and quote. The router then computes the pair address from `0xB7f907…`:
  - If that factory has a pair for the same tokens, the swap executes there. It is a different pool at a different price, so this breaks the app's promise that every swap goes to exactly this pool.
  - `poolSwapEvents` filters by `ref.id` (`src/pools/swap.ts:113`), so the result panel shows no Swap event for what was in fact a successful swap.
  - If `0xB7f907…` has no such pair, the call reverts in simulation.
- Loss is limited by the slippage limit taken from the wrong pool's quote. It is unlimited only if the user enters a manual minimum of 0.
- All other chains match: v2 and v3 factories are in the router bytecode, the standard pair hash checks out on all 16 v2 chains, and every QuoterV2's factory matches.
- Fix options (this conflicts with the user's "official factory only" decision, so the user must choose):
  - (a) Set Sepolia `v2Factory` to `0xB7f907f7…`, the factory the router uses.
  - (b) Remove v2 on Sepolia.
- In either case, update the pinned list in `src/v4/chains.test.ts`. Also add a checked-in note or script that verifies the configured factories appear in the router bytecode. The docs table alone proved insufficient.

## Medium Priority

### M1. Tempo `wrappedNative` is the router's UnsupportedProtocol placeholder, not a token
- `src/v4/chains.ts` (tempo) sets `wrappedNative: '0xBbBcC62853a5fA27b93d6Bab3E6F7ce841E25Df2'`. Upstream `DeployTempo.s.sol` has `weth9: UNSUPPORTED_PROTOCOL` with `unsupported = 0xBbBcC628…`, so `PositionManager.WETH9()` returned the placeholder contract.
- This is harmless today: `nativeWrap: false` makes `canUseNative` return false, and no pool can hold that address.
- However, the type doc in `V4Contracts` ("Token the Universal Router wraps native currency into") is false for Tempo. Celo is similar: QuoterV2.WETH9() is zero there.
- Fix: comment the Tempo entry, or make `wrappedNative` optional when `nativeWrap === false`, so that nobody later removes the `nativeWrap` flag trusting this value.

### M2. Fork tests do not cover v2 pay-native or v3 exact-input receive-native
- `tests/fork/v2-v3.fork.test.ts` covers:
  - v3: ETH→USDC exactIn and exactOut (pay native), USDC→ETH exactOut (receive native)
  - v2: WETH exactIn via Permit2, USDC→ETH exactOut (receive native)
- Not covered:
  - v2 with `payerIsUser=false` (pay native, exactIn and exactOut). This path is new; the router's v2 exact-output pays from its own balance.
  - The receive-native case where the unwrap minimum is the slippage-adjusted `limit` rather than the exact amount (exactIn with receiveNative, both versions).
- Code reading says these are correct (`src/pools/swap.ts:90-105`), but the plan's goal 2 claims both directions. Add 2 fork cases.

## Low Priority
- L1. `src/App.tsx:35-36`: the intro still says "Swap on one exact v4 pool… Pick a pool by ID or key". It should mention pasting a v2/v3 pool address.
- L2. `src/components/pool-state.tsx` `notSwappable` duplicates `isSwappable` (`src/pools/swap.ts:30`). Use `!isSwappable(state)`.
- L3. `src/lib/recent-pools.ts`:
  - The storage key stays `v4-recent-pools:*`, and v2/v3 entries have no `key`. Rolling back to the previous build would make `poolIdOf(p.key)` throw on those entries; this is only a rollback concern.
  - Old entries load correctly: the filter keeps `key`-only items, `recentPoolId` dedupes them consistently with new v4 entries (both use `JSON.stringify(key)`), and `load(p)` routes `key` to `fromKey`.
- L4. Pre-existing, not a regression, noted because it affects the limit used for the wrong side: `src/components/swap-form.tsx:104` re-parses `manualLimitText` after a mode flip or direction flip. A "maximum sent" value typed for exactOut then becomes "minimum received" in another token's decimals. This applies only when the quote failed. It existed in the v4 version; for v2/v3 it matters only on QuoterV2 or v2-liquidity errors. Consider clearing `manualLimitText` in `flip`/`edit` when the mode changes.

## Verified correct (claims I checked, not padding)
- **Value and WRAP:** `value > 0` only when `payNative`, and then `WRAP_ETH(ADDRESS_THIS, maxIn)` is always the first command, with value equal to the wrapped amount (`swap.ts:99,105`). `payNative` requires v2/v3, `nativeWrap !== false`, and the pool-side input token equal to wrappedNative (`swap.ts:124-126`). The v4 path never sets it.
- **Router balances:**
  - Pay native: `payerIsUser=false`, then `UNWRAP_WETH(MSG_SENDER, 0)` returns leftovers from exactOut or a partial v3 exactIn.
  - Receive native: recipient `ADDRESS_THIS`, then `UNWRAP_WETH(MSG_SENDER, minOut)`; for exactOut `minOut` is the requested amount. v2 exactOut over-delivery is fully unwrapped.
  - Both-native is rejected.
- **UI wiring:**
  - `currencyIn` is zero when paying native, so balance uses `getBalance`, approvals return `[]`, and the balance blocker compares against `maxIn`, which equals the wrapped value.
  - When `useNative` is false, the pool's WETH goes through Permit2 with `payerIsUser=true`.
  - The single `useNative` state cannot produce a mismatched pay/receive combination, because only one side can be WETH.
  - Quotes are keyed by `version|id|zeroForOne|mode|amount` and filtered to the current inputs (`use-quote.ts:45`). Toggling native does not change amounts or decimals on any chain where it is allowed (all have 18/18).
- **Factory gate:** a fake contract only passes if `getPool(t0,t1,fee)` / `getPair(t0,t1)` returns its own address. CREATE2 makes that impossible for a non-factory contract. Comparison is on checksummed addresses. Zero or mismatched results are rejected. Multicall3 is present on all 22 chains.
- **Quotes:**
  - v2 `getAmountOut`/`getAmountIn` match UniswapV2Library, including the +1 and the reserve guards.
  - v3 QuoterV2 struct field order is right. Exact-output reverts on a partial fill, and the router's exact-output does the same (`V3InvalidAmountOut`).
- **Swap events:** v3 negates pool-side signs; v2 uses `out - in`. Both match the v4 swapper-side convention, and the fork tests assert them.
- **v4 regressions:**
  - Old `encodeV4Swap` from HEAD and the new one produce byte-identical output: 16 cases covering native/ERC20, both directions, both modes, and with and without hookData.
  - v4 fork test files are unchanged; `setup-fork.ts` is only refactored.
  - Swap-form v4 currencies, balances and deltas resolve to the same addresses as before.
- **Chains:** `nativeWrap=false` is set exactly on Celo (42220) and Tempo (4217). wrappedNative appears in the router bytecode on every v2/v3 chain.

## Recommended Actions
1. H1: fix the Sepolia v2 factory (or drop Sepolia v2) once the user decides, and update `chains.test.ts`.
2. M2: add fork cases for v2 pay-native (exactIn and exactOut) and exactIn receive-native.
3. M1: annotate or relax `wrappedNative` on Tempo and Celo.
4. L1–L4 as convenient.

## Metrics
- Unit tests: 40/40. Typecheck: clean. Lint: not configured. Fork: 15/15 per coordinator (not re-run).

## Unresolved Questions
- H1 needs a user decision: use the router's Sepolia v2 factory `0xB7f907…` (not listed in the docs), or drop v2 on Sepolia?
