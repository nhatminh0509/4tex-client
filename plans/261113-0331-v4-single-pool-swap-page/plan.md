---
title: "Trang swap Uniswap v4 vào đúng một pool"
description: "Trang Vite + React + wagmi/viem swap vào đúng một pool Uniswap v4 do người dùng chỉ định, qua Universal Router bản gốc, dùng để test pool và hook của team."
status: in-progress
priority: P1
effort: 4d
tags: [feature, frontend, web3, uniswap-v4]
blockedBy: []
blocks: []
created: 2026-11-13
---

# Trang swap Uniswap v4 vào đúng một pool

## Tổng quan

Trang Vite + React + wagmi/viem swap vào đúng một pool Uniswap v4 do người dùng chỉ định, qua Universal Router bản gốc, dùng để test pool và hook của team. Người dùng kết nối MetaMask hoặc WalletConnect, chọn pool bằng PoolKey hoặc PoolId, xem trạng thái pool, báo giá và swap (exact input hoặc exact output, có hookData), rồi đọc kết quả hoặc lỗi revert đã giải mã. Phạm vi lấy từ buổi `ak-advise` đã được xác nhận ngày 2026-11-13.

## Mục tiêu

| # | Mục tiêu | Ưu tiên |
|---|----------|---------|
| 1 | Swap vào đúng một PoolKey v4 qua cùng đường Universal Router mà người dùng thật đi | P1 |
| 2 | Làm hành vi của hook nhìn thấy được: trạng thái pool trước và sau, event Swap đã giải mã, lỗi revert của hook đã giải mã | P1 |
| 3 | Chạy trên mọi chain trong danh sách deployment v4 của Uniswap, trừ hai devnet interop-alpha | P1 |

## Các phase

| # | Phase | Status |
|---|-------|--------|
| 1 | [Dựng dự án, chain và ví](./phase-01-start.md) | Pending |
| 2 | [Chọn pool](./phase-02-pool-selection.md) | Pending |
| 3 | [Trạng thái pool](./phase-03-pool-state.md) | Pending |
| 4 | [Thực hiện swap](./phase-04-swap-execution.md) | Pending |
| 5 | [Kết quả và giải mã revert](./phase-05-result-and-revert-decoding.md) | Pending |
| 6 | [Kiểm thử end-to-end trên fork](./phase-06-fork-e2e-verification.md) | Pending |

Các phase chạy theo thứ tự: phase 2 đến 5 mỗi phase dựa trên trạng thái của phase trước, và phase 6 kiểm chứng tất cả.

## Các quyết định (đã xác nhận với người dùng)

- Công nghệ: Vite + React + TypeScript + wagmi 3 + viem 2 + @tanstack/react-query. Không dùng gói SDK của Uniswap; ABI viết tay và tối giản.
- Router: chỉ dùng địa chỉ "Universal Router" bản gốc trên mỗi chain (không dùng 2.1.1). Router này dùng struct của v4-periphery trước tháng 3/2026, **không có** `minHopPriceX36`.
- Chain: 22 chain trong `content/protocols/v4/deployments.mdx` của `Uniswap/docs`, trừ interop-alpha-0 và interop-alpha-1. Cả 22 chain đều có trong `viem/chains` 2.57.19.
- Tra PoolId: `PositionManager.poolKeys(slice(poolId, 0, 25))`, dự phòng bằng log `Initialize` của `PoolManager`, luôn kiểm tra lại bằng cách hash.
- Approve: `approve` ERC20 on-chain cho Permit2, sau đó `Permit2.approve(token, router, amount, expiration)`. ETH native bỏ qua cả hai bước.
- Test fork tự deploy hook test trên anvil fork của Base (máy đã cài Foundry 1.7.1).
- Ngôn ngữ giao diện: tiếng Anh. Hosting và deploy nằm ngoài phạm vi.

## Sự thật đã xác minh (nguồn đọc ngày 2026-11-13)

- `Actions.sol` (v4-periphery main): SWAP_EXACT_IN_SINGLE 0x06, SWAP_EXACT_OUT_SINGLE 0x08, SETTLE_ALL 0x0c, TAKE_ALL 0x0f.
- `Commands.sol` (universal-router main): SWEEP 0x04, V4_SWAP 0x10.
- `IV4Router.sol` ở commit 2827167 (trước thay đổi tháng 3/2026): ExactInputSingleParams gồm (poolKey, zeroForOne, amountIn, amountOutMinimum, hookData), struct exact output có dạng tương tự.
- `CustomRevert.sol`: `error WrappedError(address target, bytes4 selector, bytes reason, bytes details)`.
- Cờ quyền của hook là 14 bit thấp của địa chỉ hook (`Hooks.sol`, BEFORE_INITIALIZE ở bit 13 xuống AFTER_REMOVE_LIQUIDITY_RETURNS_DELTA ở bit 0).

## Ngoài phạm vi

Uniswap v3/v2, multi-hop hoặc định tuyến, giao diện quản lý thanh khoản, router tùy chỉnh hoặc router test, Universal Router 2.1.1, backend, hosting/deploy, giao diện tiếng Việt.

## Tiêu chí thành công

- [ ] `npm run build` và `npm run typecheck` qua; `npm test` qua các unit test.
- [ ] `npm run test:fork` qua: swap exact input và exact output trên pool có hook trên fork, cả với ETH native và ERC20 làm đầu vào, có hookData khác rỗng, cùng một lần hook cố ý revert được giải mã thành tên lỗi tùy chỉnh.
- [ ] PoolId của một pool chưa từng được mint qua PositionManager tra ra đúng PoolKey nhờ nhánh dự phòng quét log Initialize.
- [ ] MetaMask và WalletConnect (quét QR bằng điện thoại) đều kết nối và đổi chain được (kiểm tra thủ công, cần `VITE_WC_PROJECT_ID`).

## Nhật ký kiểm định

### Phiên 1 (2026-11-13)

- Kết quả xác minh: đã xác minh 6 (mã byte action, mã byte command, struct router trước 2026, WrappedError, cờ hook, 22 chain trong viem 2.57.19), thất bại 0, chưa xác minh 1 (router bản gốc đã deploy trên từng chain có nhận struct trước `minHopPriceX36` hay không; test fork số 2 kiểm tra trên Base).
- Hỏi: dùng Universal Router nào? Đáp: chỉ bản gốc.
- Hỏi: chain nào? Đáp: tất cả chain trong tài liệu deployment, trừ interop-alpha-0 và interop-alpha-1.
- Hỏi: pool có hook của test fork lấy từ đâu? Đáp: tự deploy hook test trên fork.
- Rà soát: tên file đổi sang kebab-case theo quy tắc dự án; phần nhập ABI của hook được thống nhất giữa phase 5 và 6.

## Review khi triển khai (2026-11-13)

Review độc lập: `plans/reports/code-reviewer-261113-1100-v4-swap-page-review.md`. Đã sửa: báo giá cũ có thể đặt giới hạn cho dữ liệu nhập mới hơn (báo giá giờ được gắn với dữ liệu nhập của nó); revert của Quoter không được giải mã và chặn các pool có hook (đã giải mã, kèm nhập giới hạn thủ công); nút "Send anyway" bỏ qua các điều kiện chặn; exact input với ETH native không sweep lại ETH thừa; lần tra pool đến muộn có thể áp vào chain mới; khung kết quả dùng chiều swap hiện tại của form; approve không chặn khi đang tải; reset allowance kiểu USDT; approve bị revert và các lần đọc tiếp theo bị lỗi đều im lặng; cảnh báo khớp thiếu sai; các đoạn quét log không mở rộng lại; cách xử lý dấu nháy, độ sẵn sàng và kiểm tra PID của fork.sh. Cũng đã sửa trong lúc kiểm chứng: trạng thái pool đọc số block đã cache sau một lần swap. Không đổi: URL fork hiện ra với `ps` cục bộ (anvil không có dạng biến môi trường); kiểm tra số dư bỏ qua gas với đầu vào native; không hủy được lần quét log.

## Việc còn mở

- `VITE_WC_PROJECT_ID` đã nằm trong `.env` (được git bỏ qua) ở gốc repo (cung cấp ngày 2026-11-13). Phase 1 phải giữ `.env` trong `.gitignore` khi bộ khung Vite ghi lại file này, và không được ghi đè `.env`.
- `FORK_RPC_URL` (RPC Base riêng có chứa access token) nằm trong cùng file `.env`. `scripts/fork.sh` phải đọc nó từ `.env` và không bao giờ in ra log hay kết quả test.
