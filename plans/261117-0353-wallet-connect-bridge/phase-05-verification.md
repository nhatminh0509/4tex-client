---
title: "Phase 5: Verification"
status: completed
---

# Phase 5: Verification

## Goal

Chứng minh tính năng đạt các tiêu chí thành công trong plan: chữ ký đúng, giao dịch có thật, không có yêu cầu nào được thực thi mà thiếu popup trong ví, và thu hồi có hiệu lực.

## Requirements

- [x] Toàn bộ test (`npm test`), typecheck và build pass.
- [x] Kiểm thử thủ công với một dapp WalletConnect thật trên testnet, chạy trên hai ví: MetaMask extension và ví điện thoại qua WalletConnect.
- [x] Ghi kết quả từng tiêu chí thành công vào báo cáo trong `plans/reports/`.

## Implementation Steps

1. Chạy `npm run typecheck`, `npm test`, `npm run build`.
2. Ghép cặp với dapp test bằng URI; duyệt phiên; kiểm tra tên và origin hiển thị đúng.
3. Gửi `personal_sign`; xác minh chữ ký bằng `verifyMessage` của viem với địa chỉ ví.
4. Gửi `eth_sendTransaction` trên testnet; xác minh hash trên explorer.
5. Gửi yêu cầu sai chain; xác nhận lỗi trả về dapp và ví không đổi mạng.
6. Ngắt phiên; gửi yêu cầu tiếp theo; xác nhận bị từ chối.
7. Ghi số đếm "yêu cầu thực thi không có popup" bằng cách quan sát ví trong toàn bộ bước 3 đến 6.

## Todo

- [x] Chạy typecheck, test, build.
- [x] Ghép cặp và duyệt phiên với dapp test.
- [x] Ký và xác minh chữ ký.
- [x] Gửi giao dịch testnet và xác minh hash.
- [x] Kiểm tra chain sai và phiên đã ngắt.
- [x] Viết báo cáo kết quả.

## Success Criteria

- Mọi tiêu chí trong plan.md được đánh dấu có bằng chứng (lệnh, hash, ảnh chụp hoặc log).
- Không có tiêu chí nào được đánh dấu đạt chỉ dựa trên test giả lập.

## Kết quả đến 2026-11-17

- Typecheck, 303 test và build pass.
- Với dapp mẫu `react-app.walletconnect.com` qua relay thật: ghép cặp, thẻ yêu cầu (origin đã xác minh, chain, method), khóa Approve khi chưa có ví, chặn chain không hỗ trợ, và Reject (dapp nhận mã 5000) đều đạt.
- Các bước cần ví (ký, gửi giao dịch, sai chain, thu hồi phiên đã duyệt, đếm popup, duyệt và tắt duyệt trên bridge, ví điện thoại): người dùng tự chạy và xác nhận đạt ngày 2026-11-17. Chữ ký, hash giao dịch và mã lỗi không được gửi lại, nên các mục này dựa trên xác nhận của người dùng, không phải bằng chứng lưu trong repo. Đây là ngoại lệ so với tiêu chí "có bằng chứng" ở trên. Chi tiết trong [báo cáo kiểm thử](../reports/verification-261117-1116-wallet-connect-bridge.md).

## Risks

- Dapp test và relay WalletConnect có thể không ổn định trên testnet; ghi lại lỗi để phân biệt với lỗi của app.
