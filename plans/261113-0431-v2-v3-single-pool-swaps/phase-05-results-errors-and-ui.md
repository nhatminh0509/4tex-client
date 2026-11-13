---
phase: 5
title: "Phase 5: Kết quả, lỗi và giao diện"
status: todo
priority: P1
effort: "5h"
dependencies: [4]
---

# Phase 5: Kết quả, lỗi và giao diện

## Tổng quan

Giải mã event swap và lỗi router của v2/v3 trong panel kết quả, và điều chỉnh giao diện theo version của pool.

## Yêu cầu

- [x] Event Swap:
  - Pool v3: `Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)`. Lưu ý dấu tính từ phía pool (dương = vào pool), ngược với dấu tính từ phía người swap của v4; hiển thị kèm nhãn rõ ràng.
  - Pair v2: `Swap(address indexed sender, uint amount0In, uint amount1In, uint amount0Out, uint amount1Out, address indexed to)`.
  - Lọc theo địa chỉ pool.
- [x] Biến động số dư của người dùng: ERC20 qua log Transfer (có sẵn); native qua chênh lệch số dư (có sẵn); các lần deposit/withdraw của W không tính là chuyển khoản của người dùng.
- [x] Các lỗi đã biết được thêm: `V2TooLittleReceived()`, `V2TooMuchRequested()`, `V2InvalidPath()`, `V3TooLittleReceived()`, `V3TooMuchRequested()`, `V3InvalidSwap()`, `V3InvalidAmountOut()`, `V3InvalidCaller()`, `InsufficientETH()`, `InsufficientToken()`, cùng các lỗi chuỗi `UniswapV2: INSUFFICIENT_*` của pair v2 (vốn đã là `Error(string)`). Lấy chữ ký chính xác từ mã nguồn universal-router ở commit 5aefc7e.
- [x] Giao diện:
  - Thanh pool: tag version (`v2`, `v3`, `v4`), phí, địa chỉ pool (v2/v3) hoặc PoolId (v4).
  - Cài đặt: hookData và ABI hook chỉ hiện với v4.
  - Nút chuyển native/wrapped cạnh token pill khi pool chứa wrapped native.
  - Chi tiết pool: reserve (v2), tick/liquidity/phí (v3), giao diện v4 hiện có.
  - Panel kết quả: các dòng event Swap phù hợp với từng version.

## File cần tạo / sửa

- Sửa: `src/v4/result.ts` → chuyển các phần dùng chung sang `src/pools/result.ts`; thêm bộ phân tích event v2/v3
- Sửa: `src/v4/errors.ts` (thêm lỗi), `src/v4/errors.test.ts`
- Sửa: `src/components/pool-state.tsx`, `src/components/swap-form.tsx`, `src/components/tx-result.tsx`

## Các bước thực hiện

1. Thêm ABI event và bộ phân tích; unit test việc đổi dấu cho v3.
2. Thêm các đoạn lỗi và test giải mã cho một lỗi v2 và một lỗi v3.
3. Cập nhật các component theo `PoolRef.version`.
4. Kiểm tra trình duyệt trên Base (không cần ví): nhận diện cả hai pool, báo giá hiện ra, cài đặt ẩn hookData với v2/v3.

## Việc cần làm

- [x] Phân tích event Swap của v2/v3
- [x] Lỗi router v2/v3
- [x] Giao diện theo version
- [x] Kiểm tra trình duyệt

## Tiêu chí thành công

- Một swap v3 trong test fork hiện amount0/amount1 theo góc nhìn của người dùng, khớp với biến động số dư thực tế.
- Không có ô hookData nào được hiển thị cho pool v2/v3 (kiểm tra theo cách không cần render component: component cài đặt nhận `version`, và việc kiểm tra trình duyệt không cần fork xác nhận điều này).
