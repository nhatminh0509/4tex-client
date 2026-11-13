---
title: Kế hoạch swap Uniswap v2 và v3 vào đúng một pool
date: 2026-11-13
summary: "Plan sáu phase; router đã deploy dùng input V2/V3 5 trường, nhánh main đã thêm trường thứ sáu"
---

# Kế hoạch swap Uniswap v2 và v3 vào đúng một pool

## Đã làm gì

Lập kế hoạch hỗ trợ v2/v3 cho trang swap vào đúng một pool: `plans/261113-0431-v2-v3-single-pool-swaps` (6 phase). Phạm vi được xác nhận với người dùng trong một buổi advise: test pool của team, dán và tự nhận diện (32 byte = PoolId v4, 20 byte = pool v2/v3), chỉ factory chính thức của Uniswap, cho chọn native hoặc token wrapped, dùng cùng Universal Router.

## Phát hiện

- Nhánh `main` của universal-router đã thêm trường thứ sáu kiểu `uint256[]` vào input swap V2/V3. Ở commit 5aefc7e (thế hệ của router bản gốc) chúng nhận 5 trường. Cùng cái bẫy với `minHopPriceX36` của v4, nên phase 1 là một điểm chặn bằng swap thật trên fork.
- Path của V2 được giải mã bằng `toAddressArray(3)`, nên phải được ABI-encode dưới dạng `address[]` dù chú thích trong mã nguồn ghi là `bytes`.
- Tài liệu liệt kê v2 trên 16 và v3 trên 16 trong 22 chain. Ink và Soneium không có cả hai.
- Token wrapped native sẽ được đọc từ `PositionManager.WETH9()` của v4 thay vì gán cứng WBNB/WPOL/WAVAX.

## Bước tiếp theo

Triển khai bằng `/ak-cook plans/261113-0431-v2-v3-single-pool-swaps/plan.md`, bắt đầu từ spike kiểm chứng layout ở phase 1 trên fork Base.

> Ghi chép lịch sử của công việc, không phải căn cứ lâu dài. Với các quyết định hiện tại hãy ưu tiên tài liệu, spec hoặc ADR.
