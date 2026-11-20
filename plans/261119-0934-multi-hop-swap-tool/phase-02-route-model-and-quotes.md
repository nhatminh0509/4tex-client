---
phase: 2
title: "Mô hình route và báo giá"
status: completed
priority: P1
effort: "6h"
dependencies: [1]
---

# Phase 2: Mô hình route và báo giá

## Mục tiêu

Có một module thuần (không React) biến danh sách `PoolRef` thành route đã nối token, và báo giá route theo cả hai chế độ.

## Thiết kế

Tạo `src/pools/route.ts`:

- `type RouteHop = { ref: PoolRef; zeroForOne: boolean; tokenIn: Address; tokenOut: Address; bridge?: 'wrap' | 'unwrap' }`. `bridge` mô tả bước nối với chặng **trước** nó khi một bên là ETH gốc (v4 `currency = 0x0`) và bên kia là WETH.
- `resolveRoute(refs, v4: V4Chain, startToken: Address): RouteHop[]`
  - Ném `RouteError` khi: 0 hoặc hơn 4 chặng; các pool khác chain; chặng `i+1` không chứa token ra của chặng `i` (coi ETH và `v4.wrappedNative` là nối được nếu `v4.nativeWrap !== false`); `startToken` không thuộc pool đầu tiên.
  - `startToken` do người dùng chọn trong hai token của pool đầu tiên; hướng của các chặng sau tự suy ra.
- `quoteRoute(client, v4, hops, { mode, amount, hookData[], padBps })`:
  - exactIn: gọi `quotePool` xuôi từng chặng, đầu ra chặng `i` là đầu vào chặng `i+1`. Trả về `amounts[]` (độ dài `n+1`).
  - exactOut: gọi `quotePool` ngược từ chặng cuối. Với mỗi lượng trung gian, cộng đệm `padBps` (dùng `applySlippage(x, 'exactOut', padBps)`) trước khi quote chặng trước nó. Trả về `amounts[]` đã gồm đệm, để phase 3 dùng làm `amountOut` của từng chặng.
  - Mỗi chặng lỗi thì trả lỗi kèm chỉ số chặng, để UI chỉ ra chặng hỏng.
- Dùng lại `quotePool`, `swapTokens` từ [src/pools/swap.ts](../../src/pools/swap.ts) và `applySlippage` từ [src/v4/router.ts](../../src/v4/router.ts). Không copy logic quote.

## File tạo / sửa

- Tạo: `src/pools/route.ts`, `src/pools/route.test.ts`

## Việc cần làm

1. Viết `resolveRoute` và `RouteError`.
2. Viết `quoteRoute` cho hai chế độ.
3. Unit test `resolveRoute`: route 1, 2, 4 chặng; 5 chặng bị từ chối; chặng không nối được; nối ETH↔WETH sinh đúng `bridge`; chain không khớp. Dùng `PoolRef` dựng tay, không cần RPC.
4. Unit test `quoteRoute` với client giả lập chỉ cho v2 (quote tính từ reserve) để kiểm tra thứ tự xuôi/ngược và đệm.

## Kiểm chứng

- `npx vitest run src/pools/route.test.ts`
- `npm run typecheck`
