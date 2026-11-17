---
title: "Wallet Connect Bridge: chuyển tiếp ví cho dapp khác"
description: "Thêm tool để app đóng vai ví WalletConnect không giữ key, nhận phiên từ dapp khác và chuyển tiếp yêu cầu ký, giao dịch tới ví đang kết nối."
status: completed
priority: P2
effort: "5d"
tags: [feature, frontend, auth]
created: 2026-11-17
---

# Wallet Connect Bridge: chuyển tiếp ví cho dapp khác

## Overview

Tool mới `Wallet Connect Bridge` (route `#/bridge`, vai trò Developer) để app đóng vai ví WalletConnect. Dapp khác ghép cặp với app bằng URI WalletConnect. Mỗi phiên phải được bạn duyệt. Khi dapp gửi yêu cầu, app chuyển tiếp tới ví đang kết nối (MetaMask extension hoặc ví điện thoại qua WalletConnect). Mọi yêu cầu ký và giao dịch đều được duyệt trong ví gốc. App không giữ private key và không tự ký.

Luồng ghép cặp: dapp hiển thị QR, bạn dán hoặc quét URI vào app. App không hiện QR cho dapp quét. Đây là điều chỉnh so với preview đã xác nhận trước đó, vì WalletConnect đặt bên tạo mã ở dapp.

## Goals

| # | Goal | Priority |
|---|------|----------|
| 1 | Tool hiện trên home, tìm được bằng ô search, nhóm theo vai trò Developer | P1 |
| 2 | Ghép cặp với dapp bằng URI; hiển thị tên, origin, icon, chain dapp yêu cầu trước khi duyệt | P1 |
| 3 | Chuyển tiếp `eth_accounts`, `eth_requestAccounts`, `eth_chainId`, `personal_sign`, `eth_signTypedData_v4`, `eth_sendTransaction` tới ví đang kết nối | P1 |
| 4 | Không lưu private key; không tự duyệt yêu cầu ký hoặc giao dịch | P1 |
| 5 | Thu hồi phiên; yêu cầu sau khi thu hồi bị từ chối | P1 |
| 6 | Metadata ví tùy chỉnh (tên, icon, URL) hiển thị cho dapp, ghi rõ là không xác thực | P2 |
| 7 | Duyệt từng yêu cầu ký/giao dịch trên bridge trước khi tới ví, có tùy chọn tắt (thêm ngày 2026-11-17) | P1 |
| 8 | Impersonate một địa chỉ bất kỳ như impersonator.xyz: giao dịch giả lập bằng `eth_call`, yêu cầu ký bị từ chối (thêm ngày 2026-11-17) | P1 |

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Phase 1: Dependency spike](./phase-01-dependency-spike.md) | Completed |
| 2 | [Phase 2: Session pairing](./phase-02-session-pairing.md) | Completed |
| 3 | [Phase 3: Request forwarding](./phase-03-request-forwarding.md) | Completed |
| 4 | [Phase 4: Bridge UI](./phase-04-bridge-ui.md) | Completed |
| 5 | [Phase 5: Verification](./phase-05-verification.md) | Completed |
| 6 | [Phase 6: Request review](./phase-06-request-review.md) | Completed |
| 7 | [Phase 7: Impersonation](./phase-07-impersonation.md) | Completed |

Các phase chạy tuần tự: phase 2 cần thư viện đã xác nhận ở phase 1; phase 3 cần session ở phase 2; phase 4 gắn UI vào logic đã có.

## Key decisions

- Thư viện phía ví: `@reown/walletkit` (1.6.0 đã kiểm tra trên npm). Phụ thuộc `@walletconnect/core` 2.25.0 có thể xung đột với `@walletconnect/ethereum-provider` ^2.26.0 đang dùng. Phase 1 quyết định cuối cùng.
- Project ID riêng cho WalletKit, đặt tên `VITE_WALLETKIT_PROJECT_ID`, không dùng chung `VITE_WC_PROJECT_ID`.
- Chuyển tiếp dùng kết nối wagmi hiện tại, qua EIP-1193 provider gốc của connector (không dùng `getConnectorClient`, xem phase 3), không tạo kết nối ví mới.
- Trạng thái phiên do WalletKit quản lý; app không tự lưu secret. Metadata tùy chỉnh lưu trong localStorage vì chỉ là nhãn hiển thị.

## Success Criteria

- [x] `personal_sign` trả chữ ký mà `verifyMessage` của viem xác nhận đúng địa chỉ ví gốc.
- [x] `eth_sendTransaction` đã duyệt trả hash có thật trên explorer của chain đó.
- [x] Số yêu cầu được thực thi mà không qua popup của ví gốc: 0.
- [x] Sau khi thu hồi phiên, yêu cầu tiếp theo bị từ chối: 100%.
- [x] Yêu cầu sai chain trả lỗi về dapp, không đổi mạng im lặng: 100%.
- [x] `npm run build` và `npm test` pass.

Kết quả kiểm thử: [verification-261117-1116-wallet-connect-bridge.md](../reports/verification-261117-1116-wallet-connect-bridge.md). Năm tiêu chí đầu được đánh dấu theo xác nhận của người dùng ngày 2026-11-17, sau khi tự chạy checklist với ví; chữ ký và hash không được lưu trong repo.

## Unresolved questions

- Quét QR bằng camera chưa làm; bridge chỉ nhận URI dán vào.

Đã giải quyết: người dùng đồng ý app nhận URI thay vì hiện QR. Phiên được WalletKit lưu trong storage của trình duyệt (với tiền tố `wc-bridge`), nên còn lại sau khi tải lại trang.
