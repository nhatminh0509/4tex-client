---
phase: 4
title: "Phase 4: Swap encoding and native wrap"
status: todo
priority: P1
effort: "6h"
dependencies: [3]
---

# Phase 4: Swap encoding and native wrap

## Overview

Encode Universal Router commands for v2/v3 single-pool swaps, including the native wrap/unwrap choice, and share the command assembly with v4.

## Requirements

- [x] Router constants (from `Commands.sol`): `V3_SWAP_EXACT_IN 0x00`, `V3_SWAP_EXACT_OUT 0x01`, `SWEEP 0x04`, `V2_SWAP_EXACT_IN 0x08`, `V2_SWAP_EXACT_OUT 0x09`, `WRAP_ETH 0x0b`, `UNWRAP_WETH 0x0c`. Recipient sentinels: `MSG_SENDER = address(1)`, `ADDRESS_THIS = address(2)` (ActionConstants).
- [x] v3 path: exact input `tokenIn ‖ fee ‖ tokenOut`; exact output reversed `tokenOut ‖ fee ‖ tokenIn` (V3SwapRouter decodes exact-output paths from the output side).
- [x] v2 path: `[tokenIn, tokenOut]` as `address[]` for both modes.
- [x] Command sequences, where W = wrapped native:
  - ERC20 in, ERC20 out: `SWAP(recipient = MSG_SENDER, payerIsUser = true)`.
  - Native in (exact in): `WRAP_ETH(ADDRESS_THIS, amountIn)`, `SWAP(MSG_SENDER, payerIsUser = false)`; value = amountIn.
  - Native in (exact out): `WRAP_ETH(ADDRESS_THIS, amountInMax)`, `SWAP(MSG_SENDER, payerIsUser = false)`, `UNWRAP_WETH(MSG_SENDER, 0)` to return unused W as native; value = amountInMax.
  - Native out: `SWAP(ADDRESS_THIS, payerIsUser = true)`, `UNWRAP_WETH(MSG_SENDER, minOut)`.
- [x] Native option only when the pool holds `wrappedNative`; a "pay with ETH / WETH" toggle on that side; approvals for the wrapped token are skipped when paying native.
- [x] Shared assembly: extract a `RouterPlan = { commands: Hex[]; inputs: Hex[]; value: bigint }` builder used by v4 (`V4_SWAP` + optional `SWEEP`) and v2/v3; `buildExecute` stays the single place that adds the deadline.

## Files to Create / Modify

- Create: `src/router/commands.ts` (constants, sentinels, `RouterPlan` helpers)
- Create: `src/v3/encode.ts`, `src/v2/encode.ts`, `src/v3/encode.test.ts`, `src/v2/encode.test.ts`
- Modify: `src/v4/router.ts` (use the shared helpers, behaviour unchanged), `src/v4/execute.ts` (accept a `RouterPlan`), `src/components/swap-form.tsx` (dispatch by version)

## Implementation Steps

1. Move command constants and the `concatHex` assembly into `src/router/commands.ts`; keep `encodeV4Swap`'s output byte-identical (its unit tests must pass unchanged).
2. Write v3 and v2 encoders for the four sequences above.
3. Unit tests decode each sequence and check command bytes, recipients, `payerIsUser`, path order for exact output, and `value`.
4. Wire into the swap form; the native toggle sets which currency the user pays or receives.

## Todo

- [x] Shared router command helpers, v4 tests unchanged
- [x] v3 encoder and tests
- [x] v2 encoder and tests
- [x] Native toggle in the swap form

## Success Criteria

- `npm test` passes, including the existing `router.test.ts` unchanged.
- Phase 6 fork tests cover all four sequences for both v2 and v3.

## Risks

- Exact-output v3 path direction is easy to get backwards; the unit test pins it and the fork test proves it.
