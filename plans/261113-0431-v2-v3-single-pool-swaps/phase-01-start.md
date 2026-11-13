---
phase: 1
title: "Phase 1: Kiểm chứng layout router và bảng chain"
status: todo
priority: P1
effort: "5h"
dependencies: []
---

# Phase 1: Kiểm chứng layout router và bảng chain

## Tổng quan

Chứng minh trên fork Base rằng Universal Router bản gốc nhận layout swap V2/V3 5 trường, rồi mở rộng `src/v4/chains.ts` với địa chỉ contract v2/v3 và token wrapped native.

## Yêu cầu

- [x] Một spike không bỏ đi: test fork (giữ lại làm test fork v2/v3 đầu tiên) swap 0.01 WETH → USDC qua pool v3 WETH/USDC 0.05% của Base và qua pair v2 WETH/USDC của Base, dùng input dựng tay, `payerIsUser = true`, sau các bước approve Permit2. Cả hai phải thành công. Điểm chặn: nếu một trong hai revert vì lỗi giải mã hoặc layout thì dừng và hỏi (điều kiện dừng của plan).
- [x] `V4Chain` có thêm các trường tùy chọn `v2Factory`, `v3Factory`, `v3QuoterV2` và trường bắt buộc `wrappedNative`, tất cả đã checksum.
- [x] Địa chỉ chép từ `content/protocols/v2/deployments.mdx` và `content/protocols/v3/deployments/v3-*-deployments.mdx` của `Uniswap/docs`, chỉ cho 22 chain hiện có. Chain không có version nào thì để trường đó là undefined.
- [x] `wrappedNative` lấy từ `PositionManager.WETH9()` đọc trên từng chain (PositionManager của v4 có trong bảng cho cả 22 chain), đối chiếu với mục "Wrapped Native Token" trong tài liệu khi có. Ghi nguồn trong chú thích.

## File cần tạo / sửa

- Sửa: `src/v4/chains.ts` (không đổi tên gì; thêm trường và giá trị)
- Sửa: `src/v4/chains.test.ts` (trường mới hợp lệ, v2/v3 xuất hiện đúng trên các chain được ghi trong tài liệu)
- Tạo: `tests/fork/v2-v3-layout.fork.test.ts`

## Các bước thực hiện

1. Tìm pool v3 WETH/USDC 0.05% (`factory.getPool(WETH, USDC, 500)`) và pair v2 (`factory.getPair`) trên Base; ghim cả hai địa chỉ vào test.
2. Viết test spike chạy với `FORK_ANVIL_URL`, dùng lại client và tài khoản mới của `tests/fork/setup-fork.ts` (nạp WETH bằng cách wrap ETH qua `WETH.deposit`).
3. Encode input theo layout đã xác minh: v3 `(address, uint256, uint256, bytes, bool)` với path đóng gói `tokenIn ‖ uint24 fee ‖ tokenOut`; v2 `(address, uint256, uint256, address[], bool)`.
4. Chạy `npm run test:fork`. Nếu xanh thì tiếp tục; nếu không thì dừng.
5. Thêm các trường chain: viết một script dùng một lần nhỏ trong thư mục tạm (không commit) để phân tích tài liệu và gọi `WETH9()` trên từng chain, rồi dán kết quả vào `chains.ts`.

## Việc cần làm

- [x] Spike layout v2/v3 xanh trên fork Base
- [x] Các trường và giá trị trong `chains.ts` cho 22 chain
- [x] Cập nhật `chains.test.ts`

## Tiêu chí thành công

- Cả hai swap trong spike thành công và số dư USDC của người dùng tăng ít nhất bằng lượng nhận tối thiểu.
- `npm test` qua; `chains.test.ts` khẳng định v2 có trên 16 chain được ghi trong tài liệu và v3 trên 20 (16 mainnet cộng Sepolia, Base Sepolia, Arbitrum Sepolia và Unichain Sepolia, mà các trang v3 liệt kê ở cột thứ hai), và cả hai đều không có trên Ink hay Soneium. <!-- Updated: implementation 2026-11-13 - số chain v3 được sửa từ 16 thành 20 -->

## Rủi ro

- RPC của Robinhood Chain và Tempo có thể không trả lời `WETH9()`; khi đó lấy địa chỉ từ tài liệu và ghi chú lại.
- Native của Tempo là `USD` trong viem; nếu `WETH9()` trả về token không phải bản wrap của coin native thì tắt tùy chọn native ở đó và ghi chú lại.
