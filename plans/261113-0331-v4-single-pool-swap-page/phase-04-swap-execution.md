---
phase: 4
title: "Phase 4: Swap execution"
status: todo
priority: P1
effort: "1d"
dependencies: [3]
---

# Phase 4: Swap execution

## Overview

Quote with V4Quoter, handle approvals, encode the Universal Router `V4_SWAP` command for the selected pool, simulate it from the user's address, then send it.

## Requirements

- [x] Form: direction (zeroForOne), mode (exact input / exact output), amount, slippage % (default 0.5), deadline minutes (default 20), hookData hex (default `0x`, validated as even-length hex). Show the input token balance.
- [x] Quote: `simulateContract` on V4Quoter `quoteExactInputSingle` / `quoteExactOutputSingle` with `QuoteExactSingleParams (poolKey, zeroForOne, exactAmount, hookData)`. Debounce input; show quote, min received or max sent, and the quoter's gas estimate.
- [x] Approvals for ERC20 input only, each shown as a step that hides when already satisfied:
  1. `ERC20.allowance(user, permit2)` ≥ amount, else `approve(permit2, maxUint256)`.
  2. `Permit2.allowance(user, token, router)` returns (amount uint160, expiration uint48, nonce uint48); if amount < needed or expired, `Permit2.approve(token, router, maxUint160, now + 30 days)`.
- [x] Encoding (original Universal Router, pre-`minHopPriceX36` structs):
  - Exact input: actions `0x06 0x0c 0x0f`; params `[ExactInputSingleParams(poolKey, zeroForOne, amountIn, amountOutMinimum, hookData), (currencyIn, amountIn), (currencyOut, amountOutMinimum)]`.
  - Exact output: actions `0x08 0x0c 0x0f`; params `[ExactOutputSingleParams(poolKey, zeroForOne, amountOut, amountInMaximum, hookData), (currencyIn, amountInMaximum), (currencyOut, amountOut)]`.
  - V4_SWAP input = `abi.encode(bytes actions, bytes[] params)`. Commands = `0x10`; when input is native ETH and mode is exact output, commands = `0x10 0x04` with SWEEP input `abi.encode(address token = 0, address recipient = connected address, uint256 amountMin = 0)` so leftover ETH returns to the user.
  - Call `execute(bytes commands, bytes[] inputs, uint256 deadline)` with `value` = amountIn (exact in) or amountInMaximum (exact out) when input is native, else 0.
- [x] Pre-send: `simulateContract` of `execute` with `account` = connected address. Block the Swap button on failure and pass the error to phase 5's decoder. Note in the UI that the quote came from the Quoter as `msg.sender`, so a sender-dependent hook may quote differently than the simulation.
- [x] After the receipt, call pool-state `refetch` and hand the receipt to phase 5.
- [x] Exact output underfill: <!-- Updated: review 2026-11-13 - assumption corrected --> no extra check is needed. `TAKE_ALL(currencyOut, amountOut)` reverts with `V4TooLittleReceived` when the credit is short (V4Router at commit 2827167), so an underfilled exact-output swap reverts on the original router. The planned warning was removed.
- [x] Native input always appends SWEEP (not only for exact output), so ETH the swap did not use never stays in the router.
- [x] When the Quoter reverts, the user can enter the limit by hand; Quoter errors (`UnexpectedRevertBytes`, `NotEnoughLiquidity`) are decoded and unwrapped.

## Files to Create

- `src/v4/router.ts` (Universal Router + Permit2 + Quoter ABI fragments, `encodeV4Swap`)
- `src/v4/router.test.ts`
- `src/hooks/use-quote.ts`, `src/hooks/use-approvals.ts`
- `src/components/swap-form.tsx`

## Implementation Steps

1. Write `encodeV4Swap({ poolKey, zeroForOne, mode, amount, limit, hookData, nativeIn, recipient })` returning `{ commands, inputs, value }`. Keep action and command bytes as named constants with the source file in a comment.
2. Unit test the encoder: decode its output with `decodeAbiParameters` and assert the action bytes, struct field order, and that SWEEP appears only for native exact output.
3. Build `useQuote` with debounce and error surfacing.
4. Build `useApprovals` returning the ordered list of pending approval steps.
5. Build `SwapForm` combining the above with the simulate-then-send flow and `useWaitForTransactionReceipt`.

## Todo

- [x] `encodeV4Swap` and unit tests
- [x] Quoter hook
- [x] Approval steps (ERC20 to Permit2, Permit2 to router)
- [x] Swap form with simulate, send, receipt, refetch

## Success Criteria

- Unit tests pass for both modes and both native and ERC20 input.
- The phase 6 fork test swaps succeed using exactly this encoder.

## Stop condition

If the fork simulation reverts in a way that points to struct layout (for example a decode failure inside the router), stop and compare with the router's deployed v4-periphery version rather than guessing a new layout.
