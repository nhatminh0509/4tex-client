---
phase: 3
title: "RouteForm nhận số lượng và mode từ ngoài"
status: completed
priority: P1
effort: "0.5d"
dependencies: []
---

# Phase 3: RouteForm nhận số lượng và mode từ ngoài

## Goal

Cho `RouteForm` nhận thêm prop tuỳ chọn `amountText`, `mode` và `onAmountChange`, để trang Smart swap giữ số lượng và mode (cần chúng để xếp hạng trước khi biết đường). Trang Swap hiện tại không truyền các prop này nên hành vi giữ nguyên.

## Context

- `src/components/route-form.tsx:59-60`: `mode` và `amountText` đang là state nội bộ. Các chỗ đổi giá trị nằm quanh dòng 216 (chọn ô nhập), dòng 222 (flip mode) và dòng 304 (nút Max).
- `src/components/swap-page.tsx` render `RouteForm` mà không truyền các prop này.

## Files to Create / Modify

- Modify: `src/components/route-form.tsx`

## Tasks & Steps

1. Thêm prop tuỳ chọn `amount?: { text: string; mode: SwapMode; onChange: (text: string, mode: SwapMode) => void }`. Khi có prop thì giá trị lấy từ prop; khi không có thì dùng `useState` như hiện tại. Tách logic này ra một hook nhỏ `useControllable` ngay trong file, để mọi chỗ `setMode` / `setAmountText` cũ đi qua cùng một hàm.
2. Mọi chỗ đổi `mode` hoặc `amountText` (gõ vào ô, flip, Max, chọn ô pay/receive) đều gọi qua hàm chung đó.
3. `onFlip` vẫn do trang cha xử lý. Với Smart swap, flip nghĩa là đổi chiều tokenIn và tokenOut (phase 4).
4. Không đổi gì khác trong `RouteForm`: quote, approve, simulate, gửi giao dịch, lịch sử.

## Todo

- [x] Thêm prop `amount` controlled cho `RouteForm`
- [x] Đưa mọi chỗ đổi mode/amount qua một hàm chung
- [x] Kiểm tra thủ công trang Swap cũ không đổi

## Verification

- `npm run typecheck`.
- `npm test` pass mà không phải sửa test cũ.
- Thủ công (`npm run dev`): trên trang Swap với 2 pool, gõ số lượng, bấm Max, flip và đổi exactIn/exactOut, hành vi giống trước khi sửa.

## Risks

- Đây là thay đổi duy nhất chạm vào code đang chạy. Giữ diff nhỏ, và không đổi thứ tự hook để tránh lỗi Rules of Hooks.
