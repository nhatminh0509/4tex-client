---
phase: 5
title: "Test fork, tài liệu và review"
status: completed
priority: P1
effort: "0.5d"
dependencies: [4]
---

# Phase 5: Test fork, tài liệu và review

## Goal

Chứng minh trên fork Base rằng app chọn đúng đường có output cao hơn và swap thành công ở cả exactIn lẫn exactOut, router không giữ lại token nào sau swap. Đồng thời cập nhật README và review toàn bộ thay đổi.

## Context

- `tests/fork/multihop.fork.test.ts` đã có `V3_WETH_USDC_500`, `V2_WETH_USDC`, một pool v4 ETH, và các helper `swapRoute` / `routerHoldings`.
- `README.md`: bảng tool (dòng 8), mục Swap, và câu "multi-hop routes are not supported" ở dòng 103 cần xem lại.

## Files to Create / Modify

- Create: `tests/fork/auto-route.fork.test.ts`
- Modify: `README.md`

## Tasks & Steps

1. **Fork test:**
   - Whitelist gồm v3 WETH/USDC 0.05%, v2 WETH/USDC và pool v4 ETH. Chạy `findPaths`, `preselect` và quote với `cache` chung, rồi `rankRoutes` cho WETH→USDC.
   - Kiểm tra đường xếp đầu có output ≥ mọi đường khác, và bằng quote riêng của chính đường đó qua `quoteRoute` không cache.
   - Swap đường xếp đầu bằng `buildRoutePlan` ở exactIn và exactOut. Sau mỗi lần, `routerHoldings()` phải bằng `EMPTY`.
   - Thêm một ca 2 chặng có nối ETH↔WETH (ví dụ USDC→WETH→ETH→token A qua pool v4 của fork, nếu setup có sẵn) để chứng minh đường có bridge cũng chạy được.
   - Đếm số lần gọi `quotePool` khi có cache, để chứng minh các chặng dùng chung chỉ được quote một lần.
2. **README:** thêm dòng Smart swap vào bảng tool, thêm một mục ngắn (whitelist local/global, tìm đường ≤4 chặng, lọc trước khi quá 50 đường, không trừ gas), và thêm bước deploy lại Apps Script cho tab `pool_whitelist`. Sửa lại câu ở dòng 103 nếu đã sai.
3. **Review:** chạy `/ak-code-review` trên toàn bộ diff, tập trung vào: cache quote không bị dùng lẫn giữa các input khác nhau; kiểm tra lại `detectPool` không bị bỏ qua; trang Swap cũ không đổi hành vi.

## Todo

- [x] Viết `auto-route.fork.test.ts`
- [x] Cập nhật README
- [x] Chạy code review và xử lý kết quả
- [x] typecheck, test và test:fork pass

## Verification

- `npm run typecheck`
- `npm test`
- `npm run test:fork`: test mới pass, các test fork cũ pass mà không phải sửa.

## Risks

- State của fork thay đổi theo block được pin. Test chỉ so sánh tương đối (đường đầu ≥ các đường khác), không kiểm tra con số tuyệt đối.
