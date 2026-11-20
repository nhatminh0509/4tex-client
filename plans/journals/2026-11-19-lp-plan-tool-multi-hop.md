---
title: Lập plan tool Multi-hop
date: 2026-11-19
summary: Plan cho tool swap qua chuỗi 1–4 pool v2/v3/v4 trong một lệnh Universal Router
---

# Lập plan tool Multi-hop

## Chuyện gì đã xảy ra
Sau buổi ak-advise, đã lập plan `plans/261119-0934-multi-hop-swap-tool` cho tool Multi-hop riêng: nhập từng chặng (PoolId v4 hoặc địa chỉ pool v2/v3), trộn version, exactIn và exactOut, trả/nhận ETH gốc, tối đa 4 chặng.

## Quyết định
- Mỗi chặng v4 là một lệnh `V4_SWAP` riêng với `SETTLE` / `SWAP_*_SINGLE` / `TAKE`, giữ layout router bản gốc.
- Chặng giữa của exactIn tiêu `CONTRACT_BALANCE` của router.
- exactOut chạy xuôi từng chặng exactOut, lượng trung gian có đệm slippage, rồi `SWEEP` phần dư.
- Không viết lại `buildSwapPlan`; tách popover slippage/deadline/gas thành component dùng chung.

## Rủi ro mở
`SETTLE`/`TAKE` đã có trong bảng giải mã `src/router/decode-commands.ts`, nhưng `OPEN_DELTA` và `CONTRACT_BALANCE` chưa được kiểm chứng trong repo. Phase 1 là điểm chặn bằng fork test.

## Bước tiếp theo
Chạy `/ak-cook plans/261119-0934-multi-hop-swap-tool/plan.md`, bắt đầu từ phase 1.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
