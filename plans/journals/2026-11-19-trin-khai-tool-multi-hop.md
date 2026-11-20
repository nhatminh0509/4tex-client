---
title: Triển khai tool Multi-hop
date: 2026-11-19
summary: Tool swap qua 1–4 pool v2/v3/v4 trong một lệnh Universal Router; fork test pass ngay lần đầu
---

# Triển khai tool Multi-hop

## Chuyện gì đã xảy ra
Đã triển khai plan `plans/261119-0934-multi-hop-swap-tool`: module `src/pools/route.ts` (`resolveRoute`, `quoteRoute`, `buildRoutePlan`), encoder `v4HopStep` và `sweepToken`, trang `#/multihop`, popover cài đặt dùng chung `swap-settings.tsx`, và `TxResult` nhận event của nhiều pool.

## Bằng chứng
- 7 fork test multi-hop pass ngay lần đầu trên fork Base. Chúng kiểm chứng `CONTRACT_BALANCE`, `SETTLE`/`TAKE` với `OPEN_DELTA`, wrap/unwrap giữa các chặng và `SWEEP`, và router còn 0 token sau mỗi swap.
- Toàn bộ 24 fork test, 534 unit test, typecheck và build đều pass.

## Quyết định
- Không viết spike riêng cho phase 1: viết encoder trước rồi kiểm chứng bằng chính fork test cuối cùng.
- `scripts/fork.sh` chuyển tham số cho vitest để chạy một file.

## Còn lại
- Trang Swap không tự load pool từ `?pool=` khi chạy dev: StrictMode chạy effect hai lần, nên lần load đầu bị huỷ. Lỗi này có từ trước, chưa sửa.
- Thông báo `RouteError` chưa được dịch sang tiếng Việt.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
