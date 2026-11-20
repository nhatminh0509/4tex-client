---
phase: 3
title: "Encode router plan cho route"
status: completed
priority: P1
effort: "1d"
dependencies: [1, 2]
---

# Phase 3: Encode router plan cho route

## Mục tiêu

`buildRoutePlan(hops, intent)` trả về một `RouterPlan` duy nhất cho cả route, ở cả exactIn và exactOut, có ETH gốc ở hai đầu và ở chỗ nối.

## Thiết kế

Thêm vào `src/v4/router.ts` (giữ nguyên `encodeV4Swap`):
- Hằng số `ACTIONS.SETTLE`, `ACTIONS.TAKE`, `OPEN_DELTA`, `CONTRACT_BALANCE` đã kiểm chứng ở phase 1.
- `v4HopStep({ poolKey, zeroForOne, mode, amount, limit, hookData, payerIsUser, settleAmount, recipient })` trả về một `RouterStep` `V4_SWAP` với ba action:
  - exactIn: `SETTLE(currencyIn, settleAmount, payerIsUser)`, `SWAP_EXACT_IN_SINGLE(amountIn = OPEN_DELTA)`, `TAKE(currencyOut, recipient, OPEN_DELTA)`.
  - exactOut: `SWAP_EXACT_OUT_SINGLE(amountOut, amountInMaximum)`, `SETTLE(currencyIn, OPEN_DELTA, payerIsUser)`, `TAKE(currencyOut, recipient, OPEN_DELTA)`.

Thêm `sweepToken(token, recipient)` vào `src/router/commands.ts` (cùng dạng `sweepEth`).

`buildRoutePlan` trong `src/pools/route.ts`:

| Vị trí | exactIn | exactOut |
|---|---|---|
| Chặng đầu | Trả từ ví (`payerIsUser = true`, `amount = amountIn`), hoặc từ router nếu trả ETH gốc | `amountOut = amounts[1]`, `maxIn = limit` |
| Chặng giữa | `amount = CONTRACT_BALANCE`, `payerIsUser = false`, `minOut = 0`, nhận về `ADDRESS_THIS` | `amountOut = amounts[i+1]`, `maxIn = amounts[i]`, trả từ router |
| Chặng cuối | `minOut = limit`, nhận về `MSG_SENDER` (hoặc `ADDRESS_THIS` rồi `UNWRAP_WETH` nếu nhận ETH gốc) | `amountOut = amount`, nhận về ví |
| Chỗ nối ETH→WETH | `WRAP_ETH(ADDRESS_THIS, CONTRACT_BALANCE)` | như exactIn |
| Chỗ nối WETH→ETH | `UNWRAP_WETH(ADDRESS_THIS, 0)` | như exactIn |
| Cuối plan | — | `SWEEP` từng token trung gian và token đầu vào về ví; `UNWRAP_WETH(MSG_SENDER, 0)` và `sweepEth` khi có ETH/WETH |

- Trả ETH gốc: `value = maxIn`; nếu chặng đầu cần WETH thì thêm `WRAP_ETH(ADDRESS_THIS, maxIn)` ở đầu.
- Với v4 trả ETH gốc ở exactIn, luôn thêm `sweepEth(recipient)` cuối plan như `encodeV4Swap` đang làm.
- Không dùng `SETTLE_ALL`/`TAKE_ALL` trong route vì chúng gắn với `msg.sender`.

## File tạo / sửa

- Sửa: `src/v4/router.ts`, `src/router/commands.ts`, `src/pools/route.ts`
- Sửa: `src/pools/route.test.ts`, `src/v4/router.test.ts`
- Không sửa: `buildSwapPlan`, `encodeV4Swap`

## Việc cần làm

1. Thêm hằng số, `v4HopStep`, `sweepToken`.
2. Viết `buildRoutePlan` theo bảng trên.
3. Unit test: decode `commands` bằng [src/router/decode-commands.ts](../../src/router/decode-commands.ts) để kiểm tra thứ tự lệnh, recipient và amount cho: route cùng version (v3→v3), trộn version (v2→v3→v4), trả ETH ở đầu, nhận ETH ở cuối, nối ETH↔WETH ở giữa, mỗi trường hợp cả exactIn và exactOut.
4. `decode-commands` đã giải mã được `SETTLE`/`TAKE`, nên không cần sửa nó; dùng trực tiếp trong test.

## Kiểm chứng

- `npx vitest run src/pools src/v4 src/router`
- `npm run typecheck`
