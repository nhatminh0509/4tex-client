---
phase: 5
title: "Phase 5: Kết quả và giải mã revert"
status: todo
priority: P1
effort: "4h"
dependencies: [4]
---

# Phase 5: Kết quả và giải mã revert

## Tổng quan

Cho thấy swap đã làm gì, hoặc chính xác vì sao thất bại, kể cả các lỗi phát sinh bên trong hook.

## Yêu cầu

- [x] Khung thành công: hash giao dịch kèm liên kết explorer (`chain.blockExplorers.default.url`), trạng thái, gas đã dùng, giá gas thực tế.
- [x] Giải mã log `Swap(id indexed, sender indexed, int128 amount0, int128 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint24 fee)` của PoolManager, lọc theo PoolId đã chọn; hiện số lượng theo đơn vị token và giải thích dấu (âm = đã trả vào pool).
- [x] Tính biến động token thực tế của người dùng từ log Transfer của ERC20 và thay đổi số dư native, và với exact output thì cảnh báo khi nhận được ít hơn yêu cầu.
- [x] Bộ giải mã revert dùng cho cả giả lập lẫn receipt thất bại (phát lại giao dịch bằng `call` tại block của nó để lấy dữ liệu revert):
  1. Gỡ `WrappedError(address target, bytes4 selector, bytes reason, bytes details)` theo đệ quy; hiện target, selector hàm của hook, và lý do bên trong.
  2. Giải mã các lỗi đã biết từ danh sách cục bộ: lỗi của PoolManager và Hooks, `V4TooLittleReceived` / `V4TooMuchRequested` của V4Router, `DeadlinePassed` / `ExecutionFailed` của Universal Router, `AllowanceExpired` / `InsufficientAllowance` của Permit2, `Error(string)` và `Panic(uint256)` của ERC20.
  3. Còn lại thì hiện selector và dữ liệu thô.
- [x] Ô nhập ABI của hook: một textarea để người dùng dán JSON ABI của hook, giúp lỗi tùy chỉnh của chính hook được giải mã theo tên; các đoạn lỗi của nó được truyền cho `decodeRevert` dưới dạng `extraAbis` và lưu trong localStorage theo chainId và địa chỉ hook.

## File cần tạo

- `src/v4/errors.ts` (danh sách ABI lỗi + `decodeRevert`)
- `src/v4/errors.test.ts`
- `src/components/tx-result.tsx`

## Các bước thực hiện

1. Thu thập chữ ký lỗi từ `IPoolManager.sol`, `Hooks.sol`, `CustomRevert.sol` của v4-core, `IV4Router.sol` của v4-periphery, `IUniversalRouter.sol` của universal-router, `IAllowanceTransfer.sol` của Permit2 ở các phiên bản dùng trong plan này; chỉ giữ các đoạn lỗi.
2. Viết `decodeRevert(data, extraAbis)` có gỡ WrappedError theo đệ quy.
3. Unit test với `WrappedError` encode tay bọc một lỗi tùy chỉnh, cùng `V4TooLittleReceived`.
4. Dựng `TxResult` cho trường hợp thành công, giả lập thất bại và thất bại on-chain.

## Việc cần làm

- [x] Danh sách ABI lỗi
- [x] `decodeRevert` gỡ WrappedError và test
- [x] Giải mã event Swap và tính biến động của người dùng
- [x] Component `TxResult`, hỗ trợ dán ABI của hook

## Tiêu chí thành công

- Lần hook cố ý revert ở phase 6 hiện đúng tên lỗi tùy chỉnh của hook, cả khi giả lập lẫn khi buộc gửi.
- Một swap thành công trên fork hiện event Swap đã giải mã với cùng tick mà phase 3 hiện sau khi refetch.
