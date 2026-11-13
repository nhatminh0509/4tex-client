# Code Review: Uniswap v4 single-pool swap page

## Scope
- Files: src/v4/*.ts, src/hooks/*.ts, src/lib/*.ts, src/components/*.tsx, src/App.tsx, src/wagmi.ts, scripts/fork.sh, tests/fork/*.ts, test-fork/src/*.sol
- Plan: plans/261113-0331-v4-single-pool-swap-page (plan.md, phase-04)
- Checks run: `npm run typecheck` passes; `npm test` 22/22 pass. Fork tests not re-run, because they need the private RPC.
- Accepted as given, not re-checked: action and command bytes, the 5-field struct, and the SWEEP refund on exact output.

## Overall
The encoder is correct and small. The limit math rounds the right way: min-out rounds down and max-in rounds up. TAKE_ALL and SETTLE_ALL carry the right min and max values. The main risks are in the React layer. The swap can be sent with a limit taken from a quote for older inputs. The "Send anyway" path skips every guard. Quoter reverts are never decoded, so any pool whose hook reverts inside the Quoter cannot be swapped from this page.

## High

### H1. A stale quote sets the slippage limit for a newer amount, mode, direction or hookData (possible money loss)
- swap-form.tsx:59, 67-69, 88, 93-95; use-quote.ts:21-24
- `amount` updates on every keystroke. The quote query is keyed on a value that lags 400 ms behind (`useDebounced`). During those 400 ms, `quote.data` still holds the result for the previous amount. So `limit` is computed from the old quote. The "Waiting for quote" blocker does not fire, because `quote.data` is set. Then `request()` combines the new `amount` with the old `limit`.
- Scenario: "1" ETH has been quoted (min out ≈ 2990 USDC). The user changes the field to "10" and clicks Swap within 400 ms. The page simulates and sends a 10 ETH exact-input swap with `amountOutMinimum` ≈ 2990 USDC, which is about 90% effective slippage. The simulation passes, so nothing stops the transaction, and on mainnet it can be sandwiched. The "Min received" line also still shows the old value.
- Exact output works the same way in the other direction. If the user lowers the amount out, the old and larger `amountInMaximum` (and for native input, the old and larger `value`) is used.
- Variant: switching mode or direction changes the decimals of `exactTok` immediately (line 56/59). `mode` is not debounced but `amount` is, so the quote request mixes the new mode with the old bigint, which was parsed with the other token's decimals. If that request resolves before the debounce fires, a limit for a completely different amount is shown and used.
- Variant: `hookData` is debounced for the quote (use-quote.ts:22) but sent raw (swap-form.tsx:94). A hook whose pricing depends on hookData gets a limit computed under the previous hookData.
- Fix: return the inputs together with the quote, e.g. `{ ...quote, args }` from the queryFn. Accept the quote only when `args.amount === amount && args.mode === mode && args.zeroForOne === zeroForOne && args.hookData === hookData`. Otherwise set `limit` to undefined and keep "Waiting for quote" as a blocker. Alternatively, build `request()` from the debounced values and block while they differ from the live ones.

### H2. Quoter reverts are not decoded, and a hook that reverts in the Quoter makes the pool unswappable
- quote.ts:24-29; errors.ts:7-59; swap-form.tsx:87, 199, 235-243
- V4Quoter turns every non-quote revert into `UnexpectedRevertBytes(bytes revertData)` (v4-periphery `QuoterRevert.parseQuoteAmount`). It also reverts with `NotEnoughLiquidity(PoolId)` on a partial fill (`BaseV4Quoter._swap`). Neither error is in `KNOWN_ERRORS_ABI`, and `decodeRevert` does not unwrap `UnexpectedRevertBytes`. So a hook revert during quoting shows as "Quote failed: unknown error 0x…", even when the hook ABI has been pasted.
- Worse: `quote.error` is a blocker (line 87), so Swap is disabled. Swap is disabled, so no simulation runs. No simulation means the "Send anyway" button never appears (it is shown only when `outcome.kind === 'simulation-failed'`). Any hook that rejects the Quoter as `msg.sender` (an allowlisted router, a sender-gated hook) can therefore never be simulated or swapped. The UI even states that the Quoter and the router are different senders. This defeats plan goal 2 (decoded hook reverts) for the quote path. The fork revert test (swap.fork.test.ts:103-123) only goes through `simulateSwap`, so this gap is not covered.
- Fix: add `error UnexpectedRevertBytes(bytes revertData)` and `error NotEnoughLiquidity(bytes32 poolId)` to `KNOWN_ERRORS_ABI`, and unwrap `UnexpectedRevertBytes` the same way as `ExecutionFailed`. Let a quote failure still allow "Simulate swap" with a user-entered limit, or at least let the user run the simulation. Add a fork test that decodes `Blocked` from `quoteSingle`.

## Medium

### M1. "Send anyway" skips every blocker and can send unvalidated or stale parameters
- swap-form.tsx:213-215, 111-115
- The button is disabled only by `busy`. After a failed simulation the user can change the amount, mode, hookData or slippage, then click it. It skips the simulation (the intended part), but also the `blockers` list: wrong chain, invalid hookData, approvals pending, insufficient balance, quote missing.
- `buildExecute(v4, request(), …)` runs before any try block. With `limit` undefined (quote pending or failed, or invalid slippage) or odd-length hookData, the encoder throws. The result is an unhandled promise rejection with no UI feedback, and because line 113 already cleared `outcome`, the button disappears. With valid but stale inputs it sends the H1 mismatch with no simulation at all.
- Fix: apply the same blockers except the simulation result, or store the exact `call` that failed simulation and re-send only that. Move `buildExecute` inside try.

### M2. Native exact-input leaves leftover ETH in the router whenever less than msg.value is settled
- router.ts:104-117
- SETTLE_ALL pays the actual debt from the router's ETH balance. For exact input, `value = amountIn` and no SWEEP is added. If the router swap settles less than `amountIn`, the difference stays in the Universal Router, and anyone can sweep it with a SWEEP command (MEV bots do this). This happens with a partial fill because the price limit is hit, which is plausible for thin team test pools when the slippage tolerance is wide or the pool changed after the quote. It also happens with a beforeSwapReturnDelta hook that behaves differently for the router than for the Quoter.
- The Quoter's NotEnoughLiquidity check does not protect against this, because the quote and the execution are separate steps. The page exists to test arbitrary hooks.
- Fix: append `SWEEP(address(0), recipient, 0)` for every native-input swap, not only exact output. It costs a few thousand gas. Extend the fork test to assert `getBalance(universalRouter) === 0n` after exact-in native (swap.fork.test.ts:60-76).

### M3. A pool lookup still running when the chain changes is applied to the new chain
- pool-picker.tsx:35-45, 47-67; App.tsx:14-17, 22
- `load()` captures `chainId` and `client`. An Initialize-log scan can take minutes. If the user switches chain meanwhile, `changeChain` clears `pool`, but the old call later runs `onSelect(...)` with a key and token metadata (symbol, decimals) from the old chain. App then reads pool state and offers swaps on the new chain.
- For CREATE2-deployed hooks or tokens at the same address on several chains, the user may swap on a chain they did not mean to, using possibly wrong decimals. The pool panel never names the chain.
- Fix: tag each load with a request id and the chainId, and ignore the result if either changed. Or pass an AbortSignal into the scan and abort it on chain change. Show the chain name in the pool panel.

### M4. The result panel labels balance changes with the current direction, not the one that was swapped
- swap-form.tsx:230; tx-result.tsx:28, 67-75
- `deltaIn`/`deltaOut` are computed for the direction captured when the swap was sent. `TxResult` is rendered with the live `zeroForOne`. Flipping the Direction select after a swap swaps the symbols and decimals on the "Your balance change" and underfill lines, so the numbers are formatted with the wrong token. In a tool meant to make hook behaviour visible, that misreports what happened.
- Fix: store `zeroForOne`, `mode` and the token infos in the `mined` outcome and render from there.

### M5. Pending approvals do not block the swap while they load or after they fail
- swap-form.tsx:76, 89; use-approvals.ts:9-13
- `approvals.data?.length && …` is falsy while the query loads (it reloads whenever `maxIn` changes, i.e. on every 15 s quote refresh for exact output) and when it errors. `approvals.error` is never shown. Simulation catches the missing allowance, so no funds are at risk. But the user sees a Permit2/STF simulation revert instead of the approval buttons.
- Fix: block while `approvals.isPending || approvals.error` for ERC20 input, and show the error.

### M6. The ERC20 approve fails for tokens that refuse to change a non-zero allowance (USDT on Ethereum)
- approvals.ts:32-37
- If the existing allowance to Permit2 is non-zero but below `amount` (for example a finite approval set by another dApp), `approve(permit2, maxUint256)` reverts on USDT-style tokens. The step then stays pending with no explanation.
- Fix: when `0 < erc20Allowance < amount`, add an `approve(permit2, 0)` step first, or simulate the approve and show the revert.

## Low

- L1. swap-form.tsx:102-103: the approval receipt status is ignored. A reverted approve gives no message, and the step simply stays.
- L2. swap-form.tsx:138-156, result.ts:55: if `getTransaction` fails (it sits outside the try in `revertDataOfTx`) or `userDelta` throws, the outcome becomes `send-failed`. The receipt, status and tx hash of a mined transaction are then lost from the UI. Keep the `mined` outcome and attach the decode error separately.
- L3. tx-result.tsx:71-75: the underfill warning says the original router "does not revert on exact-output underfills". But router.ts:100 encodes `TAKE_ALL(currencyOut, amount)` with min = requested amount, so an underfill already reverts with `V4TooLittleReceived`. The warning is harmless but wrong. Phase-04's statement about underfill is wrong too.
- L4. swap-form.tsx:17: `FORCE_SEND_GAS = 1.5M` can run out of gas with heavy hooks. The recorded revert is then OOG and not the hook's own error. Consider `estimateGas` from a state override, or a user-editable gas limit.
- L5. pool-key.ts:110-140: the scan halves the chunk on any error (including rate limits) and never grows it again. On chains with a long history, or with `poolManagerDeployBlock = 0n` (Unichain, Robinhood), this can mean tens of thousands of requests. There is no way to cancel it (see M3).
- L6. scripts/fork.sh:39: `FORK_RPC_URL` is passed in argv, so local users can read it with `ps` while the tests run. When anvil fails to start or loses the fork connection, it may write the URL into test-fork/cache/anvil.log (git-ignored, but it stays on disk). Line 13 keeps surrounding quotes, so `FORK_RPC_URL="…"` breaks the fork, which writes the URL into the log. Lines 49-54 continue to vitest even if anvil never became ready. Lines 23-27 kill whatever PID is in the file, which may be a reused PID. Mitigations: strip quotes; fail if not ready; check that the PID is anvil (`ps -p … -o comm=`) before killing it; redact the log (`sed` the URL out) or delete it on success.
- L7. wagmi.ts:9-18 and .env.example: `VITE_RPC_<id>` values are compiled into the client bundle. The example text "e.g. a private RPC" invites putting an RPC with an access token there. Note in .env.example that these are public once built.
- L8. swap-form.tsx:71-75: the balance is fetched only on mount and after a swap, so it goes stale after outside transfers. The native balance check ignores gas.

## Verified OK
- `applySlippage` rounding (router.ts:121-124); exact-in values and exact-out SETTLE_ALL max / TAKE_ALL min (router.ts:89-101); `value` (router.ts:117).
- The Permit2 check `p2Expiration <= now` is conservative compared with Permit2's `block.timestamp > expiration`. The maxUint160 allowance is not decremented by Permit2.
- PoolId lookup: the PositionManager path and the log path are both re-hashed against the input PoolId (pool-key.ts:85, 90). Logs are filtered by PoolManager address and indexed id.
- Chain mismatch: `writeContract({ chain: v4.chain })` makes viem check the chain, so a wallet switched mid-flow throws instead of sending on the wrong chain.
- FORK_RPC_URL is not VITE_-prefixed, so Vite does not expose it. Vite's `server.fs.deny` covers `.env*` by default.

## Recommended actions (in order)
1. H1: tie the quote to its inputs and refuse to build a request from a quote for other inputs.
2. M1: put "Send anyway" behind the same blockers, or re-send only the exact call that was simulated.
3. M2: SWEEP after every native-input swap.
4. H2: decode `UnexpectedRevertBytes` / `NotEnoughLiquidity`, and allow simulation when the Quoter reverts.
5. M3, M4: fix the stale-closure bugs in the picker and the result panel.
6. M5, M6, then the Low items.

## Plan follow-ups
The phase-04 requirements are implemented except the "underfill" assumption (L3). The phase-06 fork criteria appear covered, but there is no Quoter-revert decode test (H2) and no check that the router balance is 0 after exact-in native (M2).

## Unresolved questions
- Should "Send anyway" re-send the exact simulated call (safer) or the current form state?
- When the Quoter reverts, should the user be allowed to type a manual limit, so that sender-gated hooks can be tested?
