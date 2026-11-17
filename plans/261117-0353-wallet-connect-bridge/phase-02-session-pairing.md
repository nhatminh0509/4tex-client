---
title: "Phase 2: Session pairing"
status: completed
---

# Phase 2: Session pairing

## Goal

App khởi tạo WalletKit, nhận URI ghép cặp do bạn dán, hiển thị đề xuất phiên để duyệt hoặc từ chối, và cho phép thu hồi phiên đang hoạt động.

## Requirements

- [x] Dán URI `wc:` vào ô nhập và gọi `pair` của WalletKit; URI không hợp lệ hiện lỗi rõ ràng.
- [x] Khi có đề xuất phiên, hiển thị tên, URL, icon, các chain và method dapp yêu cầu trước khi duyệt.
- [x] Duyệt phiên trả về địa chỉ ví đang kết nối cho dapp; từ chối phiên trả lỗi người dùng từ chối cho dapp.
- [x] Danh sách phiên đang hoạt động, mỗi phiên có nút "Ngắt".
- [x] Ngắt phiên làm WalletKit hủy phiên với dapp.

## Files

- Create: `src/bridge/walletkit.ts` (khởi tạo singleton WalletKit, đọc `VITE_WALLETKIT_PROJECT_ID`, metadata ví tùy chỉnh)
- Create: `src/bridge/sessions.ts` (đăng ký sự kiện đề xuất phiên, duyệt, từ chối, ngắt; cập nhật trạng thái cho UI)
- Create: `src/bridge/sessions.test.ts` (test logic với WalletKit giả lập)
- Không sửa UI ở phase này; UI thuộc phase 4.

## Implementation Steps

1. Khởi tạo `WalletKit.init` một lần với project ID và metadata lấy từ cấu hình người dùng; nếu chưa có project ID, báo rõ trong UI. Core của WalletKit phải có tiền tố storage riêng để không đụng storage của kết nối WalletConnect phía dapp (xem kết quả phase 1); kiểm thử ghép cặp trong lúc phía dapp cũng đang kết nối.
2. Đăng ký `session_proposal` và `session_delete`; đưa sự kiện vào hàng đợi có trạng thái để UI hiển thị.
3. Khi duyệt, dựng `namespaces` từ địa chỉ và chain của ví đang kết nối (wagmi `useAccount`); chỉ chấp nhận method nằm trong danh sách của phase 3.
4. Khi từ chối, gọi `rejectSession` với lỗi người dùng từ chối.
5. Ngắt phiên gọi `disconnectSession`; xác nhận sự kiện `session_delete` làm mất phiên khỏi danh sách.
6. Sự kiện phiên không được tự duyệt, kể cả khi đã có phiên trước đó với cùng origin.

## Todo

- [x] Viết `walletkit.ts` và test khởi tạo không có project ID.
- [x] Viết `sessions.ts` với hàng đợi đề xuất và danh sách phiên.
- [x] Test duyệt, từ chối, ngắt bằng WalletKit giả lập.

## Success Criteria

- Dán URI hợp lệ tạo đề xuất hiển thị đúng tên và origin trong test.
- Từ chối trả lỗi về dapp; ngắt phiên làm danh sách trống.
- Không có đường đi nào tạo phiên mà không qua bước duyệt.

## Kết quả (2026-11-17)

- `src/bridge/walletkit.ts`: tạo `Core` với `customStoragePrefix: 'wc-bridge'` cố định rồi `WalletKit.init`. Báo lỗi rõ khi thiếu `VITE_WALLETKIT_PROJECT_ID`.
- `src/bridge/namespaces.ts` (thêm so với danh sách file ban đầu): danh sách sáu method được chuyển tiếp, `checkProposal` từ chối namespace không phải EVM, chain không hỗ trợ và method không chuyển tiếp ngay khi đề xuất đến; `buildNamespaces` dựng namespace trả lời với địa chỉ ví trên từng chain.
- `src/bridge/sessions.ts`: `createBridgeSessions` nhận WalletKit qua tham số (để test), giữ đề xuất chờ duyệt kèm tên, URL, origin và kết luận của Verify API, duyệt, từ chối (`USER_REJECTED`), ngắt (`USER_DISCONNECTED`), theo dõi `proposal_expire` và `session_delete`. `startBridge`, `useBridgeStatus` và `useBridgeSnapshot` để phase 4 dùng.
- Dependency: thêm `@walletconnect/core` và `@walletconnect/utils` bản 2.25.0 làm dependency trực tiếp, và ghim `@reown/walletkit` đúng 1.6.0. Lý do: trước đó core 2.25.0 của WalletKit nằm lồng bên trong, còn `import '@walletconnect/core'` sẽ lấy bản 2.26.0 ở cấp cao nhất. Giờ WalletKit và code app dùng chung một bản core.
- Test: `namespaces.test.ts`, `sessions.test.ts`, `walletkit.test.ts` (18 test mới). Toàn bộ 279 test, typecheck và build đều pass.
- Chưa kiểm thử với relay WalletConnect thật; việc đó nằm ở phase 5.

## Chuyển sang phase sau

- Phase 3: chưa xử lý `session_request`, nên yêu cầu từ dapp sẽ treo cho tới khi phase 3 xong. Cần phát `accountsChanged` khi ví gốc đổi tài khoản, vì phiên đang giữ địa chỉ lúc duyệt.
- Phase 4: nạp module bridge theo kiểu lazy (`import()`) khi mở trang bridge, để WalletKit không làm nặng bundle chính (hiện 613 kB).
