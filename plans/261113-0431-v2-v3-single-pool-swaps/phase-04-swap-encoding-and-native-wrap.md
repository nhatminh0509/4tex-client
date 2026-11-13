---
phase: 4
title: "Phase 4: Encode swap và wrap native"
status: todo
priority: P1
effort: "6h"
dependencies: [3]
---

# Phase 4: Encode swap và wrap native

## Tổng quan

Encode các lệnh Universal Router cho swap v2/v3 vào một pool, gồm lựa chọn wrap/unwrap native, và dùng chung phần lắp ráp lệnh với v4.

## Yêu cầu

- [x] Hằng số của router (từ `Commands.sol`): `V3_SWAP_EXACT_IN 0x00`, `V3_SWAP_EXACT_OUT 0x01`, `SWEEP 0x04`, `V2_SWAP_EXACT_IN 0x08`, `V2_SWAP_EXACT_OUT 0x09`, `WRAP_ETH 0x0b`, `UNWRAP_WETH 0x0c`. Các giá trị đại diện cho người nhận: `MSG_SENDER = address(1)`, `ADDRESS_THIS = address(2)` (ActionConstants).
- [x] Path của v3: exact input `tokenIn ‖ fee ‖ tokenOut`; exact output đảo ngược `tokenOut ‖ fee ‖ tokenIn` (V3SwapRouter giải mã path của exact output từ phía đầu ra).
- [x] Path của v2: `[tokenIn, tokenOut]` dưới dạng `address[]` cho cả hai chế độ.
- [x] Các chuỗi lệnh, với W là token wrapped native:
  - Vào ERC20, ra ERC20: `SWAP(recipient = MSG_SENDER, payerIsUser = true)`.
  - Vào native (exact in): `WRAP_ETH(ADDRESS_THIS, amountIn)`, `SWAP(MSG_SENDER, payerIsUser = false)`; value = amountIn.
  - Vào native (exact out): `WRAP_ETH(ADDRESS_THIS, amountInMax)`, `SWAP(MSG_SENDER, payerIsUser = false)`, `UNWRAP_WETH(MSG_SENDER, 0)` để trả W chưa dùng về dạng native; value = amountInMax.
  - Ra native: `SWAP(ADDRESS_THIS, payerIsUser = true)`, `UNWRAP_WETH(MSG_SENDER, minOut)`.
- [x] Tùy chọn native chỉ khi pool chứa `wrappedNative`; có nút chuyển "pay with ETH / WETH" ở phía đó; bỏ qua approve cho token wrapped khi trả bằng native.
- [x] Lắp ráp dùng chung: tách một bộ dựng `RouterPlan = { commands: Hex[]; inputs: Hex[]; value: bigint }` dùng cho v4 (`V4_SWAP` + `SWEEP` tùy chọn) và v2/v3; `buildExecute` vẫn là nơi duy nhất thêm deadline.

## File cần tạo / sửa

- Tạo: `src/router/commands.ts` (hằng số, giá trị đại diện, hàm hỗ trợ `RouterPlan`)
- Tạo: `src/v3/encode.ts`, `src/v2/encode.ts`, `src/v3/encode.test.ts`, `src/v2/encode.test.ts`
- Sửa: `src/v4/router.ts` (dùng các hàm chung, hành vi không đổi), `src/v4/execute.ts` (nhận một `RouterPlan`), `src/components/swap-form.tsx` (điều phối theo version)

## Các bước thực hiện

1. Chuyển hằng số lệnh và phần lắp ráp `concatHex` vào `src/router/commands.ts`; giữ đầu ra của `encodeV4Swap` giống hệt từng byte (unit test của nó phải qua không đổi).
2. Viết bộ encode v3 và v2 cho bốn chuỗi lệnh ở trên.
3. Unit test giải mã từng chuỗi và kiểm tra mã byte lệnh, người nhận, `payerIsUser`, thứ tự path của exact output, và `value`.
4. Nối vào form swap; nút chuyển native quyết định người dùng trả hoặc nhận loại tiền nào.

## Việc cần làm

- [x] Hàm lệnh router dùng chung, test v4 không đổi
- [x] Bộ encode v3 và test
- [x] Bộ encode v2 và test
- [x] Nút chuyển native trong form swap

## Tiêu chí thành công

- `npm test` qua, gồm cả `router.test.ts` hiện có không đổi.
- Các test fork ở phase 6 bao phủ cả bốn chuỗi cho cả v2 và v3.

## Rủi ro

- Chiều của path v3 với exact output rất dễ bị ngược; unit test ghim nó lại và test fork chứng minh.
