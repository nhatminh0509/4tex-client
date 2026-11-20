---
title: "Tool Multi-hop: swap qua chuỗi pool v2/v3/v4"
description: "Thêm tool Multi-hop riêng vào 4tex để swap qua một chuỗi từ 1 đến 4 pool do người dùng nhập, trộn được v2/v3/v4, trong một lệnh Universal Router execute."
status: completed
priority: P1
effort: 4d
branch: develop
tags: [feature, frontend, web3, uniswap-v2, uniswap-v3, uniswap-v4]
blockedBy: []
blocks: []
created: 2026-11-19
---

# Tool Multi-hop: swap qua chuỗi pool v2/v3/v4

## Tổng quan

Thêm tool Multi-hop riêng vào 4tex để swap qua một chuỗi từ 1 đến 4 pool do người dùng nhập, trộn được v2/v3/v4, trong một lệnh Universal Router `execute`. Mỗi chặng nhận một PoolId v4 hoặc địa chỉ pool v2/v3 (dùng lại `detectPool`). Các chặng nối với nhau qua số dư mà router đang giữ. Phạm vi đã được xác nhận trong buổi `ak-advise` ngày 2026-11-19.

## Mục tiêu

| # | Mục tiêu | Ưu tiên |
|---|----------|---------|
| 1 | Swap qua 1–4 pool tự chọn, trộn v2/v3/v4, trong một giao dịch được simulate trước | P1 |
| 2 | Hỗ trợ exactIn và exactOut | P1 |
| 3 | Trả/nhận ETH gốc, tự wrap/unwrap ở hai đầu và ở chỗ nối ETH↔WETH | P1 |
| 4 | Router không giữ lại token nào sau swap | P1 |
| 5 | Không đổi hành vi của trang Swap một pool | P1 |

## Các phase

| # | Phase | Status |
|---|-------|--------|
| 1 | [Kiểm chứng cơ chế nối chặng trên fork](./phase-01-start.md) | Completed |
| 2 | [Mô hình route và báo giá](./phase-02-route-model-and-quotes.md) | Completed |
| 3 | [Encode router plan cho route](./phase-03-route-plan-encoding.md) | Completed |
| 4 | [Trang Multi-hop và menu](./phase-04-multihop-page-and-menu.md) | Completed |
| 5 | [Test fork đầy đủ và review](./phase-05-fork-tests-and-review.md) | Completed |

Các phase chạy tuần tự. Phase 1 là điểm chặn: nếu một cơ chế nối chặng không chạy trên Universal Router đã deploy và không giải thích được thì dừng lại và hỏi.

## Các quyết định (đã xác nhận với người dùng)

- Tool riêng trong menu (`view: 'multihop'`), không phải chế độ của trang Swap.
- Người dùng nhập từng chặng theo thứ tự; app không tự tìm route.
- Trộn version tự do. Mỗi chặng v4 là một lệnh `V4_SWAP` riêng dùng action `*_SINGLE`, giữ layout router bản gốc.
- Cả exactIn và exactOut. exactOut chạy xuôi từng chặng exactOut với lượng trung gian có đệm slippage, rồi `SWEEP` phần dư về ví.
- ETH gốc ở hai đầu và ở chỗ nối giữa các chặng.
- Tối đa 4 chặng; mỗi chặng v4 có `hookData` riêng (giả định đã nêu, người dùng không phản đối).

## Ngoài phạm vi

Tự tìm route, tool Slippage riêng, swap xuyên chain, viết lại `buildSwapPlan` của trang Swap một pool.

## Tiêu chí hoàn thành

- [x] Mục Multi-hop có trong `TOOLS`, trên trang chủ, URL `#/multihop?pools=…&chain=…` mở lại đúng route
- [x] Quote từng chặng hiện trên trang; exactIn và exactOut đều swap được
- [x] Chỉ token đầu tiên cần approve (không cần khi trả ETH gốc)
- [x] Số dư của Universal Router với mọi token trong route và ETH bằng 0 sau swap
- [x] Fork test v3→v4 và v4(ETH)→v3(WETH)→v2 pass ở cả exactIn và exactOut
- [x] Unit test cho `resolveRoute` và `buildRoutePlan`
- [x] `npm run typecheck`, `npm test` và `npm run test:fork` pass; các test fork cũ không đổi
