---
phase: 6
title: "Phase 6: Test fork, tài liệu và review"
status: todo
priority: P1
effort: "6h"
dependencies: [5]
---

# Phase 6: Test fork, tài liệu và review

## Tổng quan

Chứng minh mọi đường v2/v3 từ đầu đến cuối trên fork Base, giữ các test v4 xanh, ghi lại thay đổi trong tài liệu và có một lần review độc lập.

## Yêu cầu

- [x] `tests/fork/v2-v3.fork.test.ts` dùng pool v3 WETH/USDC 0.05% và pair v2 thật của Base, qua chính các module của ứng dụng (`detectPool`, báo giá, bộ encode, `buildExecute`, bộ phân tích kết quả):
  1. Nhận diện: pool v3 → `v3`/500; pair v2 → `v2`; địa chỉ token USDC bị từ chối vì không phải pool; một địa chỉ có `getPool` không khớp bị từ chối vì không thuộc factory (deploy một contract tối thiểu có `token0/token1/fee/tickSpacing` lên fork, hoặc dùng một pool v3 của factory khác nếu có trên Base).
  2. Exact input v3 ETH → USDC (đường wrap), báo giá bằng đầu ra thực tế, router không còn giữ ETH hay WETH sau đó.
  3. Exact output v3 USDC → ETH (đường unwrap) sau các bước approve Permit2.
  4. Exact output v3 ETH → USDC trả lại WETH chưa dùng dưới dạng ETH (số dư router bằng 0).
  5. Exact input v2 WETH → USDC (dùng trực tiếp token wrapped, Permit2).
  6. Exact output v2 USDC → ETH (đường unwrap).
- [x] Spike kiểm chứng layout ở phase 1 được giữ lại thành test hoặc gộp vào các test ở trên.
- [x] Sáu test v4 hiện có không đổi và vẫn qua.
- [x] README: hỗ trợ v2/v3, dán và tự nhận diện, nút chuyển native, chain theo từng version, các mục ngoài phạm vi.
- [x] Review code độc lập (subagent code-reviewer) kèm các sửa lỗi đã áp dụng; tóm tắt kết quả ghi trong `plan.md`.

## File cần tạo / sửa

- Tạo: `tests/fork/v2-v3.fork.test.ts`
- Sửa: `README.md`, `plan.md` (tóm tắt review), các file phase (checkbox)

## Các bước thực hiện

1. Viết test; cấp ETH cho tài khoản mới bằng `anvil_setBalance` và cấp USDC bằng cách swap trên fork trước (không can thiệp storage).
2. Chạy `npm run test:fork`, `npm test`, `npm run typecheck`, `npm run build`.
3. Cập nhật README.
4. Chạy review, sửa các phát hiện, chạy lại các kiểm tra bị ảnh hưởng.

## Việc cần làm

- [x] Sáu test fork v2/v3
- [x] Mọi test hiện có đều xanh
- [x] Đã cập nhật README
- [x] Review và sửa lỗi

## Tiêu chí thành công

- `npm run test:fork` qua từ 12 test trở lên (6 test v4, từ 6 test v2/v3 trở lên) và để cổng 8546 trống.
- `npm test`, `npm run typecheck`, `npm run build` qua.
- Review không còn phát hiện High nào chưa xử lý.
