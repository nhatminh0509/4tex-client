---
phase: 4
title: "Trang Smart swap, menu và URL"
status: completed
priority: P1
effort: "1d"
dependencies: [1, 2, 3]
---

# Phase 4: Trang Smart swap, menu và URL

## Goal

Thêm tool "Smart swap" riêng. Trang có ba phần: quản lý whitelist, chọn token vào/ra kèm số lượng và xem bảng xếp hạng các đường, và swap qua `RouteForm` trên đường đang chọn. Các pool của đường đó phải được kiểm tra lại bằng `detectPool` trước khi swap.

## Context

- `src/tools.ts` (`TOOLS`, `routeHref`), `src/lib/hash-route.ts` (`Route`, parse/format), `src/App.tsx` (render theo `route.view`, đồng bộ `chainId` cho các view có chain).
- `src/components/swap-page.tsx`: mẫu cho `PoolStrip`, `PoolDetails`, `usePoolStates`, `SwapHistory`, và cách nối `RouteForm`.
- `src/components/pool-picker.tsx`: hiển thị pool và token (`TokenAvatar`).
- `src/lib/i18n-vi.ts`: mọi chuỗi giao diện mới cần có bản tiếng Việt.

## Files to Create / Modify

- Create: `src/components/smart-swap-page.tsx`
- Create: `src/components/pool-whitelist-panel.tsx`
- Modify: `src/tools.ts`, `src/tools.test.ts`
- Modify: `src/lib/hash-route.ts`, `src/lib/hash-route.test.ts`
- Modify: `src/App.tsx`
- Modify: `src/lib/i18n-vi.ts`

## Tasks & Steps

1. **Route và menu:**
   - Thêm `{ view: 'smart-swap'; chainId?; tokenIn?: Address; tokenOut?: Address }`, URL `#/smart-swap?chain=<id>&in=<addr>&out=<addr>`.
   - Thêm mục vào `TOOLS` (label "Smart swap", roles `['trader']`, mô tả nói rõ "chỉ đi qua các pool trong whitelist").
   - `App.tsx`: render trang mới, và thêm `smart-swap` vào các nhánh đồng bộ `chainId`. Khi đổi chain thì bỏ `in`/`out` vì token thuộc chain cũ.
2. **`PoolWhitelistPanel`:**
   - Một ô textarea để dán nhiều PoolId/địa chỉ (`parsePoolInputs`). Gọi `detectPool` cho từng input song song; input nào lỗi thì báo lỗi riêng, input hợp lệ vẫn được thêm.
   - Chọn local/global khi thêm (ẩn global nếu `!sheetEnabled`).
   - Mỗi dòng hiện version, cặp token, phí, hook (nếu có), một ô `hookData` (kiểm tra hex hợp lệ), nhãn local/global, nút chuyển scope và nút xoá.
   - Hiện lỗi sync sheet bằng `useSheetError`. Panel thu gọn được khi danh sách dài.
3. **Chọn token và số lượng:**
   - Hai bộ chọn token, lấy từ tập token của các pool trong whitelist (bỏ trùng theo address, sắp theo symbol). Thêm nút đảo chiều.
   - Trang giữ `amountText` và `mode`, rồi truyền xuống `RouteForm` qua prop controlled của phase 3. Khi chưa chọn đường thì trang tự hiện một ô nhập số lượng tối giản, dùng cùng `parseAmount`.
4. **Bảng xếp hạng (`useAutoRoutes`):**
   - Mỗi dòng gồm chuỗi token với nhãn version từng chặng, số chặng, số lượng ra (exactIn) hoặc vào (exactOut), `diffBps` so với đường tốt nhất, và lỗi quote nếu có.
   - Đường tốt nhất được chọn tự động. Bấm vào dòng khác để chọn đường đó; lựa chọn tay được giữ cho tới khi cặp token hoặc whitelist đổi.
   - Hiện "đã quote X/Y đường", và báo rõ khi bị cắt bớt (`truncated` hoặc `preselect`).
   - Trạng thái rỗng: whitelist trống; chưa chọn token; không có đường nào nối hai token.
5. **Kiểm tra lại trước khi swap:**
   - Khi một đường được chọn, chạy query `detectPool` cho từng pool của đường (staleTime dài) và so với `ref` trong whitelist: version, token0/1, fee/tickSpacing hoặc PoolKey.
   - Nếu khớp, dựng `hops` bằng `resolveRoute` từ các `PoolRef` vừa detect, rồi render `RouteForm` (giống `swap-page.tsx`: `disabled` khi có pool không swap được; `hookData` lấy từ whitelist và sửa được trên form, nhưng chỉ sửa cho lần swap này, không ghi ngược vào whitelist). <!-- Updated: Validation Session 1 - hookData trên form không lưu ngược -->
   - Nếu không khớp hoặc detect lỗi, khoá swap và hiện lỗi chỉ ra pool nào, khuyên xoá rồi thêm lại.
6. **Sau khi swap:** refetch state các pool và đếm lại lịch sử (`SwapHistory`), giống `onSwapped` ở trang Swap.
7. **i18n:** thêm bản tiếng Việt cho mọi chuỗi mới vào `i18n-vi.ts`, theo quy ước giữ nguyên thuật ngữ pool, swap, hookData, PoolId.

## Todo

- [x] Thêm route `smart-swap`, mục `TOOLS`, nhánh trong `App.tsx`
- [x] Viết `PoolWhitelistPanel`
- [x] Chọn token, số lượng và đảo chiều
- [x] Bảng xếp hạng và chọn đường
- [x] Kiểm tra lại `detectPool` trước khi swap
- [x] Bản tiếng Việt trong `i18n-vi.ts`

## Verification

- `npx vitest run src/lib/hash-route.test.ts src/tools.test.ts`: parse/format `#/smart-swap` đúng, có mục trong `TOOLS`.
- `npm run typecheck` và `npm test`.
- Thủ công với dev server trên chain Base:
  - Dán 3 pool (v3 WETH/USDC 0.05%, v2 WETH/USDC, một pool v4 ETH/USDC); chọn WETH→USDC; bảng hiện ít nhất 2 đường và đường tốt nhất được chọn.
  - Bấm đường khác thì `RouteForm` đổi theo; reload URL thì mở lại đúng cặp token.
  - Sửa tay `meta` của một pool global trên sheet sao cho sai token, rồi chọn đường có pool đó: swap bị khoá và lỗi chỉ đúng pool.

## Risks

- <!-- Updated: Validation Session 1 - gộp ETH/WETH -->ETH và WETH được gộp ở hai đầu (phase 1). Trong bảng, mỗi đường ghi rõ token thật sự trả và nhận (ETH hay WETH). Đường bắt đầu từ ETH thì ví trả ETH; đường bắt đầu từ WETH thì `RouteForm` dùng nút native sẵn có (mặc định bật). Một đường kết thúc ở ETH thì người dùng nhận ETH kể cả khi họ chọn WETH: `buildRoutePlan` không wrap ở cuối, và bảng phải nói rõ điều này.
- Trang phải chạy được khi chưa kết nối ví (xem đường và quote); chỉ nút swap cần ví, giống trang Swap.
