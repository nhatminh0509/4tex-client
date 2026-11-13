---
phase: 4
title: "Phase 4: Thực hiện swap"
status: todo
priority: P1
effort: "1d"
dependencies: [3]
---

# Phase 4: Thực hiện swap

## Tổng quan

Báo giá bằng V4Quoter, xử lý approve, encode lệnh `V4_SWAP` của Universal Router cho pool đã chọn, giả lập từ địa chỉ của người dùng rồi mới gửi.

## Yêu cầu

- [x] Form: chiều swap (zeroForOne), chế độ (exact input / exact output), số lượng, slippage % (mặc định 0.5), thời hạn tính bằng phút (mặc định 20), hookData dạng hex (mặc định `0x`, kiểm tra là hex có độ dài chẵn). Hiện số dư token đầu vào.
- [x] Báo giá: `simulateContract` trên V4Quoter `quoteExactInputSingle` / `quoteExactOutputSingle` với `QuoteExactSingleParams (poolKey, zeroForOne, exactAmount, hookData)`. Debounce ô nhập; hiện báo giá, lượng nhận tối thiểu hoặc lượng gửi tối đa, và ước tính gas của quoter.
- [x] Approve chỉ cho đầu vào ERC20, mỗi bước hiện như một bước và ẩn đi khi đã đủ:
  1. `ERC20.allowance(user, permit2)` ≥ số lượng, nếu không thì `approve(permit2, maxUint256)`.
  2. `Permit2.allowance(user, token, router)` trả về (amount uint160, expiration uint48, nonce uint48); nếu amount nhỏ hơn cần hoặc đã hết hạn thì `Permit2.approve(token, router, maxUint160, now + 30 days)`.
- [x] Encode (Universal Router bản gốc, struct trước `minHopPriceX36`):
  - Exact input: actions `0x06 0x0c 0x0f`; params `[ExactInputSingleParams(poolKey, zeroForOne, amountIn, amountOutMinimum, hookData), (currencyIn, amountIn), (currencyOut, amountOutMinimum)]`.
  - Exact output: actions `0x08 0x0c 0x0f`; params `[ExactOutputSingleParams(poolKey, zeroForOne, amountOut, amountInMaximum, hookData), (currencyIn, amountInMaximum), (currencyOut, amountOut)]`.
  - Input của V4_SWAP = `abi.encode(bytes actions, bytes[] params)`. Commands = `0x10`; khi đầu vào là ETH native và chế độ là exact output thì commands = `0x10 0x04` với input của SWEEP là `abi.encode(address token = 0, address recipient = địa chỉ đã kết nối, uint256 amountMin = 0)` để ETH thừa quay về người dùng.
  - Gọi `execute(bytes commands, bytes[] inputs, uint256 deadline)` với `value` = amountIn (exact in) hoặc amountInMaximum (exact out) khi đầu vào là native, ngược lại là 0.
- [x] Trước khi gửi: `simulateContract` của `execute` với `account` = địa chỉ đã kết nối. Chặn nút Swap khi thất bại và chuyển lỗi cho bộ giải mã của phase 5. Ghi chú trên giao diện rằng báo giá lấy từ Quoter với vai trò `msg.sender`, nên hook phụ thuộc vào người gọi có thể báo giá khác với kết quả giả lập.
- [x] Sau khi có receipt, gọi `refetch` của trạng thái pool và chuyển receipt cho phase 5.
- [x] Khớp thiếu của exact output: <!-- Updated: review 2026-11-13 - assumption corrected --> không cần kiểm tra thêm. `TAKE_ALL(currencyOut, amountOut)` revert với `V4TooLittleReceived` khi lượng nhận được thiếu (V4Router ở commit 2827167), nên swap exact output bị khớp thiếu sẽ revert trên router bản gốc. Cảnh báo đã định trước đó đã bị bỏ.
- [x] Đầu vào native luôn thêm SWEEP (không chỉ với exact output), để ETH swap không dùng đến không bao giờ nằm lại trong router.
- [x] Khi Quoter revert, người dùng có thể nhập giới hạn thủ công; các lỗi của Quoter (`UnexpectedRevertBytes`, `NotEnoughLiquidity`) được giải mã và gỡ lớp bọc.

## File cần tạo

- `src/v4/router.ts` (đoạn ABI Universal Router + Permit2 + Quoter, `encodeV4Swap`)
- `src/v4/router.test.ts`
- `src/hooks/use-quote.ts`, `src/hooks/use-approvals.ts`
- `src/components/swap-form.tsx`

## Các bước thực hiện

1. Viết `encodeV4Swap({ poolKey, zeroForOne, mode, amount, limit, hookData, nativeIn, recipient })` trả về `{ commands, inputs, value }`. Giữ mã byte của action và command thành hằng số có tên, kèm file nguồn trong chú thích.
2. Unit test bộ encode: giải mã đầu ra bằng `decodeAbiParameters` rồi kiểm tra mã byte action, thứ tự trường của struct, và SWEEP chỉ xuất hiện với exact output native.
3. Dựng `useQuote` có debounce và hiện lỗi.
4. Dựng `useApprovals` trả về danh sách có thứ tự các bước approve còn thiếu.
5. Dựng `SwapForm` kết hợp các phần trên với luồng giả lập rồi mới gửi và `useWaitForTransactionReceipt`.

## Việc cần làm

- [x] `encodeV4Swap` và unit test
- [x] Hook cho Quoter
- [x] Các bước approve (ERC20 cho Permit2, Permit2 cho router)
- [x] Form swap có giả lập, gửi, receipt, refetch

## Tiêu chí thành công

- Unit test qua cho cả hai chế độ, với cả đầu vào native và ERC20.
- Các swap trong test fork ở phase 6 thành công khi dùng đúng bộ encode này.

## Điều kiện dừng

Nếu giả lập trên fork revert theo cách cho thấy lỗi layout struct (ví dụ lỗi giải mã bên trong router), hãy dừng lại và đối chiếu với phiên bản v4-periphery mà router đã deploy, không đoán một layout mới.
