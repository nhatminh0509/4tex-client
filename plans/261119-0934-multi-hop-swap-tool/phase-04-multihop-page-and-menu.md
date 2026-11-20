---
phase: 4
title: "Trang Multi-hop và menu"
status: completed
priority: P1
effort: "1d"
dependencies: [2, 3]
---

# Phase 4: Trang Multi-hop và menu

## Mục tiêu

Người dùng mở `#/multihop`, nhập 1–4 chặng, thấy quote từng chặng, approve token đầu và swap; URL giữ route để chia sẻ.

## Thiết kế

- **Route:** thêm `{ view: 'multihop'; pools?: string[]; chainId?: number }` vào [src/lib/hash-route.ts](../../src/lib/hash-route.ts). URL: `#/multihop?pools=id1,id2&chainId=8453`. Cập nhật `parseRoute`, `routeHref` và test của nó.
- **Menu:** thêm mục vào `TOOLS` trong [src/tools.ts](../../src/tools.ts) ngay sau Swap: `label: 'Multi-hop'`, `title: 'Swap through a chain of pools'`, `roles: ['trader']`, có `description`. Cập nhật `src/tools.test.ts` nếu cần.
- **App:** [src/App.tsx](../../src/App.tsx) thêm `multihop` vào các chỗ đang xử lý `chainId` của `swap` (dòng ~42, ~61, ~74) và render trang mới.
- **Tách phần cài đặt dùng chung:** chuyển popover slippage / deadline / gas trong [src/components/swap-form.tsx](../../src/components/swap-form.tsx) thành `src/components/swap-settings.tsx` (component + hook `useSwapSettings` trả về `slippageBps`, `deadlineMin`, `gas`, cờ hợp lệ). `hookData` và hook ABI ở lại `swap-form`. Trang Swap phải hiển thị và chạy y như trước.
- **Trang:** `src/components/multihop-page.tsx`
  - Danh sách chặng: mỗi chặng một ô nhập, dùng `detectPool`; hiện version, cặp token, fee; nút xoá; nút "Add hop" tắt khi đủ 4.
  - Chọn token bắt đầu (một trong hai token của pool đầu), công tắc exactIn/exactOut, ô amount, ô `hookData` cho từng chặng v4.
  - Lỗi `RouteError` hiện ngay dưới chặng gây lỗi.
  - Dòng quote: `1 ETH → 3,412.20 USDC → 3,411.85 DAI`, và nhận tối thiểu / trả tối đa.
  - Approve: `useApprovals` cho token đầu tiên với `maxIn`; bỏ qua khi trả ETH gốc.
  - Gửi: `executeCall(v4, buildRoutePlan(...), deadlineIn(...))`, simulate trước như `swap-form`. `TxResult` hiện nhận một `pool` duy nhất ([src/components/tx-result.tsx:34](../../src/components/tx-result.tsx)); cho nó nhận danh sách pool (hoặc để `pool` tuỳ chọn) để trang Multi-hop hiện kết quả mà không copy component, và giữ trang Swap không đổi.
- **Báo giá:** `src/hooks/use-route-quote.ts` dùng react-query, debounce như `use-quote.ts` (export `useDebounced` thay vì copy).
- **i18n:** thêm chuỗi mới vào [src/lib/i18n-vi.ts](../../src/lib/i18n-vi.ts).

## File tạo / sửa

- Tạo: `src/components/multihop-page.tsx`, `src/components/swap-settings.tsx`, `src/hooks/use-route-quote.ts`
- Sửa: `src/lib/hash-route.ts`, `src/lib/hash-route.test.ts`, `src/tools.ts`, `src/App.tsx`, `src/components/swap-form.tsx`, `src/hooks/use-quote.ts`, `src/lib/i18n-vi.ts`, `src/components/tx-result.tsx`, `README.md` (bảng tool và một mục mô tả Multi-hop), `src/styles.css` (nếu cần)

## Việc cần làm

1. Route và test hash-route.
2. Tách `swap-settings.tsx`, kiểm tra trang Swap không đổi.
3. Hook báo giá route.
4. Trang Multi-hop, menu, App.
5. Chạy app bằng preview, kiểm tra bằng trình duyệt: nhập 2 chặng thật trên Base, thấy quote; mở lại URL thấy đúng route; trang Swap vẫn chạy.

## Kiểm chứng

- `npm run typecheck`, `npm test`
- Kiểm tra trên trình duyệt như bước 5, kèm ảnh chụp.
