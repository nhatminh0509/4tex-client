---
phase: 3
title: "Phase 3: Trạng thái và báo giá"
status: todo
priority: P1
effort: "5h"
dependencies: [2]
---

# Phase 3: Trạng thái và báo giá

## Tổng quan

Đọc trạng thái pool v2/v3 cho panel pool và báo giá các swap exact input và exact output cho từng version.

## Yêu cầu

- [x] Trạng thái v3: `slot0()` (sqrtPriceX96, tick), `liquidity()`, `fee()`; giá tính bằng `priceFromSqrt` hiện có.
- [x] Trạng thái v2: `getReserves()` (reserve0, reserve1), giá = reserve1/reserve0 đã điều chỉnh theo số thập phân.
- [x] Một `readPoolState` theo từng version trả về cấu trúc chung cho panel (giá, cộng các số liệu riêng của từng version), được lấy lại sau mỗi swap bằng cách đọc block với `cacheTime: 0` như v4 đang làm.
- [x] Báo giá v3: QuoterV2 `quoteExactInputSingle((tokenIn, tokenOut, amountIn, fee, sqrtPriceLimitX96 = 0))` và `quoteExactOutputSingle((tokenIn, tokenOut, amount, fee, 0))` qua `simulateContract`; lấy `amountOut`/`amountIn` và `gasEstimate`.
- [x] Báo giá v2: công thức Uniswap v2 với phí 997/1000: `getAmountOut = in*997*rOut / (rIn*1000 + in*997)`, `getAmountIn = rIn*out*1000 / ((rOut-out)*997) + 1`; từ chối exact output ≥ reserve với "Not enough liquidity in this pair".
- [x] `useQuote` điều phối theo `PoolRef.version` và giữ cơ chế gắn nhãn dữ liệu nhập để tránh báo giá cũ.

## File cần tạo / sửa

- Tạo: `src/v3/quote.ts`, `src/v2/quote.ts`, `src/v2/quote.test.ts`
- Sửa: `src/v2/pair.ts`, `src/v3/pool.ts` (hàm đọc trạng thái), `src/hooks/use-quote.ts`, `src/components/pool-state.tsx`, các nơi dùng `src/v4/chains.ts`

## Các bước thực hiện

1. Thêm các hàm đọc trạng thái và một union `PoolState` cho panel.
2. Thêm đoạn ABI QuoterV2 của v3 và hàm báo giá.
3. Thêm toán v2 bằng bigint và unit test với các giá trị đã biết (ví dụ vector test của thư viện Uniswap v2: đầu vào 1e18 với reserve 1e21/1e21 → 996006981039903216).
4. Cho `useQuote` nhận một `PoolRef`; giữ nguyên đường đi của v4.
5. Cập nhật panel pool để hiện reserve cho v2 và tick/liquidity cho v3.

## Việc cần làm

- [x] Hàm đọc trạng thái v2/v3
- [x] Báo giá QuoterV2 cho v3
- [x] Toán reserve của v2 kèm test
- [x] `useQuote` và panel pool theo version

## Tiêu chí thành công

- `npm test` có các test toán v2 và qua.
- Ở phase 6, báo giá v2 và v3 trên fork khớp chính xác với đầu ra thực tế của swap với exact input (không có giao dịch nào khác trên fork xen vào).
