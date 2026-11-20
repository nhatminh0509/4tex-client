---
phase: 5
title: "Test fork đầy đủ và review"
status: completed
priority: P1
effort: "6h"
dependencies: [3, 4]
---

# Phase 5: Test fork đầy đủ và review

## Mục tiêu

Chứng minh route chạy end-to-end trên fork Base bằng chính các hàm mà trang dùng, rồi review.

## Việc cần làm

1. Tạo `tests/fork/multihop.fork.test.ts`, gọi `detectPool` → `resolveRoute` → `quoteRoute` → `buildRoutePlan` → `executeCall`, giống `v2-v3.fork.test.ts`. Gộp hoặc xoá spike `route-mechanics.fork.test.ts` của phase 1.
2. Route cần có (pool v4 lấy từ `setupFork`, thêm pool nếu cần):
   - **v3→v4:** v3 USDC→WETH, nối WETH→ETH, v4 ETH→token test. exactIn và exactOut.
   - **v4(ETH)→v3(WETH)→v2:** v4 token test→ETH, nối ETH→WETH, v3 WETH→USDC, v2 USDC→WETH. exactIn và exactOut.
   - Thêm: trả ETH gốc ở đầu, nhận ETH gốc ở cuối.
3. Mỗi test kiểm tra: giao dịch thành công; số lượng ví nhận ≥ min (exactIn) hoặc đúng `amount` (exactOut) và trả ≤ max; số dư router với mọi token trong route, WETH và ETH bằng 0; chỉ token đầu cần approve.
4. Chạy lại toàn bộ test fork cũ để chắc trang Swap không đổi.
5. Review code bằng skill review (`ak-code-review`), sửa các lỗi thật.
6. Kiểm tra lại mục Multi-hop trong `README.md` (thêm ở phase 4) khớp với hành vi cuối cùng.

## File tạo / sửa

- Tạo: `tests/fork/multihop.fork.test.ts`
- Sửa: `tests/fork/setup-fork.ts` (nếu cần pool), `README.md` (nếu lệch)
- Xoá: `tests/fork/route-mechanics.fork.test.ts` (nếu đã gộp)

## Kiểm chứng

- `npm run typecheck`, `npm test`, `npm run test:fork` đều pass.

## Điểm dừng

Nếu exactOut khi trộn version revert liên tục (không phải do đệm quá nhỏ), dừng và hỏi người dùng có thu hẹp exactOut về route cùng version không.
