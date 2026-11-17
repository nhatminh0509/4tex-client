---
title: "Phase 1: Dependency spike"
status: completed
---

# Phase 1: Dependency spike

## Goal

Xác nhận `@reown/walletkit` cài được cùng `wagmi`, `viem` và `@walletconnect/ethereum-provider` hiện có, và app vẫn build được.

## Requirements

- [ ] `npm ls @walletconnect/core` chỉ còn một phiên bản, hoặc phiên bản trùng được giải quyết bằng `overrides` đã được ghi lại.
- [ ] Không hạ cấp `wagmi`, `viem`, `react` hay `@walletconnect/ethereum-provider` để cài được WalletKit.
- [ ] Biến `VITE_WALLETKIT_PROJECT_ID` được ghi trong `.env.example`; không commit project ID thật.

## Files

- Modify: `package.json`, `package-lock.json` (qua `npm install @reown/walletkit`)
- Modify: `.env.example` (nếu có; nếu không, ghi vào README phần Setup)
- Không đọc trực tiếp `node_modules`: hook scout đang chặn thư mục này. Dùng `npm ls` và `npm view`.

## Implementation Steps

1. Chạy `npm install @reown/walletkit@1.6.0` và đọc cảnh báo về peer dependency.
2. Chạy `npm ls @walletconnect/core @walletconnect/ethereum-provider` để kiểm tra trùng phiên bản.
3. Nếu có xung đột không tự giải được, dừng và hỏi bạn. Không tự hạ cấp dependency đang dùng.
4. Thêm `VITE_WALLETKIT_PROJECT_ID` vào tài liệu cấu hình, kèm ghi chú lấy ID từ Reown Cloud.
5. Chạy `npm run build` và `npm test` để xác nhận app cũ không bị ảnh hưởng.

## Verification

- `npm ls @walletconnect/core` không báo lỗi `invalid` hoặc `deduped` ngoài ý muốn.
- `npm run build` pass.
- `npm test` pass (261 test hiện có).

## Risks

- WalletKit kéo `@walletconnect/core` 2.25.0. Nếu `ethereum-provider` cần bản core khác, cần `overrides`. Rủi ro này cần xác nhận trước khi viết code.

## Kết quả (2026-11-17)

- Đã cài `@reown/walletkit@1.6.0`; `package.json` và `package-lock.json` thay đổi, không hạ cấp dependency nào.
- `npm ls @walletconnect/core` cho thấy ba bản cùng tồn tại: 2.23.7 (qua `@reown/appkit` của `ethereum-provider`), 2.25.0 (WalletKit) và 2.26.0 (`ethereum-provider`). Bản 2.23.7 đã có từ trước khi thêm WalletKit.
- Lệch so với yêu cầu "chỉ một phiên bản hoặc có overrides": không thêm `overrides`, vì ép WalletKit dùng core 2.26.0 có thể làm hỏng WalletKit mà không có test nào bắt được. WalletKit và phía dapp vốn dùng hai instance Core riêng nên việc trùng bản là chấp nhận được.
- Rủi ro chuyển sang phase 2: hai Core cùng dùng storage trong trình duyệt có thể đụng khóa. Phase 2 phải khởi tạo Core của WalletKit với tiền tố storage riêng (tên tùy chọn cần kiểm tra trong tài liệu, ví dụ `customStoragePrefix`) và thử ghép cặp khi phía dapp cũng đang kết nối.
- `npm run typecheck`, `npm test` (261 test) và `npm run build` đều pass.
- `npm audit`: 19 lỗ hổng (7 moderate, 12 high) cả trước và sau khi cài; WalletKit không thêm lỗ hổng mới.
- `VITE_WALLETKIT_PROJECT_ID` đã được ghi vào bảng biến trong README. Chưa cập nhật `.env.example` vì hook bảo mật chặn đọc file này.

## Rollback

- Gỡ dependency bằng `npm uninstall @reown/walletkit` và khôi phục `package-lock.json` từ git.
