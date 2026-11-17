---
title: "Phase 3: Request forwarding"
status: completed
---

# Phase 3: Request forwarding

## Goal

Khi dapp gửi yêu cầu trong phiên đã duyệt, app kiểm tra method, chain và phiên, rồi chuyển tiếp tới ví đang kết nối và trả kết quả hoặc lỗi về dapp.

## Requirements

- [x] Chỉ chuyển tiếp sáu method đã chốt: `eth_accounts`, `eth_requestAccounts`, `eth_chainId`, `personal_sign`, `eth_signTypedData_v4`, `eth_sendTransaction`. Method khác trả lỗi unsupported.
- [x] Yêu cầu có chain khác chain ví đang dùng bị từ chối với lỗi EIP-1193/WalletConnect phù hợp; app không đổi mạng im lặng.
- [x] Yêu cầu từ phiên đã ngắt bị từ chối ngay.
- [x] Kết quả và lỗi từ ví gốc được trả nguyên vẹn về dapp, kể cả khi người dùng từ chối trong ví.
- [x] App không gọi API ký nào ngoài việc chuyển tiếp; không có đường đi nào dùng private key.

## Files

- Create: `src/bridge/forward.ts` (bảng method, kiểm tra chain và phiên, gọi `getConnectorClient` của wagmi, ánh xạ lỗi)
- Create: `src/bridge/forward.test.ts` (test với connector client giả lập)
- Modify: `src/bridge/sessions.ts` (đăng ký sự kiện `session_request` và gọi `forward.ts`)

## Implementation Steps

1. Xác nhận API của wagmi phiên bản đang dùng để lấy connector client hiện tại (đọc tài liệu, không đọc `node_modules`). Ghi kết quả vào báo cáo phase.
2. Viết bảng method và hàm kiểm tra: method, chain trong yêu cầu, phiên còn hoạt động.
3. Gọi `client.request` của ví đang kết nối với đúng tham số dapp gửi; không sửa tham số.
4. Ánh xạ lỗi: người dùng từ chối trong ví giữ nguyên mã lỗi; lỗi mạng hoặc ví chưa kết nối trả lỗi có mô tả.
5. Đăng ký `session_request` trong `sessions.ts` và trả `respondSessionRequest` cho dapp.

## Todo

- [x] Viết bảng method và test từng method.
- [x] Test chain khác bị từ chối.
- [x] Test phiên đã ngắt bị từ chối.
- [x] Test người dùng từ chối trong ví được trả về dapp đúng mã.

## Success Criteria

- Sáu method đều được chuyển tiếp trong test; method khác trả lỗi.
- Test chain khác và phiên đã ngắt đều trả lỗi, không gọi ví.
- Không có mã nào trong `src/bridge/` đọc hoặc lưu private key hay seed.

## Kết quả (2026-11-17)

- API wagmi: đã xác nhận bằng typecheck rằng wagmi 3.7 có `getConnection` và `watchConnection` (tên mới, bên cạnh `getAccount`). Bridge dùng hai hàm này.
- Đổi so với plan: không dùng `getConnectorClient`. Bridge gọi thẳng EIP-1193 provider của connector (`connector.getProvider()`), vì viem client có cơ chế tự thử lại khi lỗi, có thể làm `eth_sendTransaction` hiện popup ví hai lần. Provider gốc chuyển tham số nguyên vẹn và trả lỗi gốc của ví.
- `src/bridge/forward.ts`: từ chối theo thứ tự phiên đã ngắt (4100), method không chuyển tiếp (4200), chưa kết nối ví (4900), chain chưa được duyệt cho phiên (4100), chain lệch với ví (4901, chỉ với yêu cầu ký và gửi giao dịch), và địa chỉ ký khác ví đang kết nối (4100). Lỗi từ ví giữ nguyên mã, ví dụ 4001 khi người dùng từ chối.
- Thêm so với plan: `eth_accounts`, `eth_requestAccounts` và `eth_chainId` được trả lời từ trạng thái kết nối, không mở popup và vẫn trả lời khi ví đang ở chain khác, vì dapp gọi chúng liên tục. Bridge cũng kiểm tra địa chỉ ký trong tham số phải là ví đang kết nối.
- `src/bridge/sessions.ts`: xử lý `session_request` và trả `respondSessionRequest`. Thêm `syncWallet`: khi ví gốc đổi tài khoản, cập nhật namespace của phiên và phát `accountsChanged`; khi đổi sang chain mà phiên có, phát `chainChanged`.
- Tách `src/bridge/bridge-store.ts` (thêm so với plan): phần khởi động bridge, nối với wagmi và hook React chuyển từ `sessions.ts` sang đây, để test không phải nạp cấu hình wagmi.
- Test: `forward.test.ts` (16 test) và các test mới trong `sessions.test.ts` cho chuyển tiếp, lỗi ví, phiên đã ngắt và đồng bộ ví. Toàn bộ 298 test, typecheck và build pass.
- Chưa thử với ví và relay thật; việc đó nằm ở phase 5.
