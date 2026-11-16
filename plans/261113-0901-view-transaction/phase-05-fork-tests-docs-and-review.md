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

Chứng minh decode và trace chạy trên một tx thật trên anvil, cập nhật README và `.env.example`, và cho review độc lập trước khi đóng plan.

## Files to Create / Modify

- Create: `tests/fork/tx-view.fork.test.ts`: dùng `setup-fork.ts` có sẵn, gửi một swap v4 có hook qua Universal Router và một swap bị hook revert, rồi kiểm tra:
  - `decodeTx`: input ra `execute` cùng các lệnh `V4_SWAP` → `SWAP_EXACT_IN_SINGLE`/`SETTLE_ALL`/`TAKE_ALL`, event `Swap` của PoolManager được decode bằng built-in, và có `Transfer` của token test.
  - `fetchCallTrace` trên anvil trả `ok`; `decodeTrace` có node gọi hook (`beforeSwap`) được decode bằng ABI `TestHook` đưa vào như ABI người dùng dán.
  - Tx revert: revert được decode ra custom error của hook, cả ở tổng quan lẫn ở node trace.
  - Không đưa ABI hook vào: node hook rơi về `guessed` hoặc `none` mà không làm hỏng các phần còn lại.
- Modify: `README.md`: thêm mục "Transaction view" trong "How it works" (thứ tự nguồn ABI, trace khi RPC hỗ trợ, ô dán ABI); thêm `VITE_ETHERSCAN_API_KEY` vào bảng biến kèm cảnh báo bundle; thêm vào "Known limitations" (Blockscout bị chặn trên một số chain, implementation của proxy lấy từ scan là bản hiện tại, chữ ký `guessed` có thể sai); cập nhật số test trong "Manual checks".
- Modify: `plan.md`: các mục "Ghi chú triển khai" và "Review khi triển khai".

## Tasks & Steps

1. Viết fork test. Lưu một mẫu `callTracer` thật từ anvil làm fixture cho `src/explorer/trace.test.ts` nếu phase 3 đang dùng mẫu dựng tay.
2. Chạy `npm run test:fork`: test cũ và test mới đều phải qua.
3. Cập nhật README và `.env.example`.
4. Giao cho agent `code-reviewer` review toàn bộ thay đổi. Báo cáo lưu ở `plans/reports/code-reviewer-261113-<HHmm>-tx-view-review.md`. Sửa các lỗi thật, còn mục bị bác bỏ thì ghi lý do.

## Verification

- `npm test`, `npm run typecheck`, `npm run build`, `npm run test:fork`.
- Tiêu chí chấp nhận 9 trong báo cáo brainstorm.

## Risks

- Anvil không trả `revertReason` cho custom error: decode từ `output` của node.
- `FORK_RPC_URL` không có state lịch sử ở block fork: trường hợp này đã có từ trước cho các fork test hiện tại.

## Todo

- [x] `tests/fork/tx-view.fork.test.ts` (swap, revert, trace, khi không có ABI hook)
- [x] `npm run test:fork` qua toàn bộ
- [x] Cập nhật README và `.env.example`
- [x] Review bằng `code-reviewer`, sửa lỗi thật
- [x] Ghi chú triển khai và review vào `plan.md`
