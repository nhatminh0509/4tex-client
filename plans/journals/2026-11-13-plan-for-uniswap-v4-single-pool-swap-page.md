---
title: Kế hoạch trang swap Uniswap v4 vào đúng một pool
date: 2026-11-13
summary: Plan sáu phase; router bản gốc cần struct swap v4 trước năm 2026
---

# Kế hoạch trang swap Uniswap v4 vào đúng một pool

## Đã làm gì

Lập kế hoạch cho một trang Vite + React + wagmi/viem swap vào đúng một pool Uniswap v4 do người dùng chỉ định qua Universal Router, dùng để test pool và hook của team. Plan: `plans/261113-0331-v4-single-pool-swap-page/` (6 phase: dựng dự án và chain, chọn pool, trạng thái pool, thực hiện swap, kết quả và giải mã revert, kiểm thử end-to-end trên fork).

## Phát hiện

- Nhánh `main` của v4-periphery đã thêm `minHopPriceX36` vào `ExactInputSingleParams` và `ExactOutputSingleParams` hồi tháng 3/2026. Universal Router bản gốc có trước thay đổi đó, nên plan encode theo struct 5 trường cũ (đã xác minh ở commit 2827167). Test fork số 2 là lần kiểm chứng thực tế đầu tiên.
- Tài liệu deployment của Uniswap liệt kê hai Universal Router trên mỗi chain: bản gốc có trên cả 24 chain, bản 2.1.1 có trên 14 mainnet.
- Router bản gốc chưa có cơ chế chặn `V4ExactOutputUnfilled` mới, nên trang phải tự kiểm tra việc exact output bị khớp thiếu.
- Mã byte của action (0x06, 0x08, 0x0c, 0x0f) và command của router (V4_SWAP 0x10, SWEEP 0x04) đã được xác nhận từ mã nguồn.
- Cả 22 chain mục tiêu đều có trong `viem/chains` 2.57.19; không cần `defineChain`.

## Quyết định

- Chỉ dùng Universal Router bản gốc.
- 22 chain: danh sách deployment trừ interop-alpha-0 và interop-alpha-1.
- Test end-to-end tự deploy hook trên anvil fork của Base.

## Bước tiếp theo

Triển khai bằng `/ak-cook plans/261113-0331-v4-single-pool-swap-page/plan.md`. Người dùng vẫn cần cung cấp `VITE_WC_PROJECT_ID` để kiểm tra WalletConnect.

> Ghi chép lịch sử của công việc, không phải căn cứ lâu dài. Với các quyết định hiện tại hãy ưu tiên tài liệu, spec hoặc ADR.
