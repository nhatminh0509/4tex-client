---
title: "Kiểm thử Wallet Connect Bridge (phase 5)"
description: "Kết quả kiểm thử tự động, kiểm thử với dapp WalletConnect thật, và xác nhận của người dùng cho các bước cần ví."
created: 2026-11-17
---

# Kiểm thử Wallet Connect Bridge (phase 5)

Plan: [261117-0353-wallet-connect-bridge](../261117-0353-wallet-connect-bridge/plan.md)

## Kết luận

Phần không cần ví đã được kiểm chứng, cả tự động lẫn với relay WalletConnect thật: ghép cặp, hiển thị yêu cầu, chặn chain không hỗ trợ, và từ chối phiên. Các bước cần ví ký hoặc gửi giao dịch được người dùng tự chạy theo checklist ở cuối báo cáo và xác nhận đạt ngày 2026-11-17. Chữ ký, hash giao dịch và mã lỗi của các bước đó không được gửi lại, nên phần này dựa trên xác nhận của người dùng.

## Kiểm thử tự động

| Lệnh | Kết quả |
|---|---|
| `npm run typecheck` | pass |
| `npm test` | 42 file, 303 test pass |
| `npm run build` | pass; chunk `bridge-page` 660 kB tải riêng, bundle chính 474 kB |

Test đơn vị đã phủ: kiểm tra đề xuất phiên, dựng namespace, duyệt, từ chối, ngắt, hết hạn, chuyển tiếp sáu method với tham số nguyên vẹn, từ chối phiên đã ngắt (4100), method lạ (4200), chưa có ví (4900), sai chain (4901), sai địa chỉ ký (4100), giữ mã lỗi của ví (4001), và đồng bộ `accountsChanged`/`chainChanged`.

## Kiểm thử với dapp thật

Môi trường: dev server của phiên này ở `http://localhost:5175/#/bridge`, dapp mẫu `https://react-app.walletconnect.com` (WalletConnect v2.23.10), project ID WalletKit trong `.env`, chưa kết nối ví trong app.

| Bước | Kết quả |
|---|---|
| WalletKit khởi động với tiền tố storage riêng | Đạt; không có lỗi console |
| Dán link `wc:` của dapp (Ethereum Sepolia) | Đạt; đề xuất phiên đến qua relay trong vài giây |
| Thẻ yêu cầu hiển thị | Đạt; tên "React App", URL và origin `https://react-app.walletconnect.com`, nhãn "Verified domain", mạng Sepolia, method `eth_sendTransaction, personal_sign` |
| Approve khi chưa kết nối ví | Đạt; nút bị khóa, có thông báo cần kết nối ví |
| Reject | Đạt; dapp nhận lỗi `User rejected.` mã 5000, thẻ biến mất |
| Dapp chỉ yêu cầu Polygon Mumbai (chain 80001, app không hỗ trợ) | Đạt; thẻ ghi "The dapp does not ask for any chain this app supports.", Approve bị khóa; Reject trả mã 5000 |

## Trạng thái các tiêu chí thành công trong plan

| Tiêu chí | Trạng thái |
|---|---|
| `personal_sign` trả chữ ký xác minh được | Đạt theo xác nhận của người dùng (không có chữ ký lưu lại) |
| `eth_sendTransaction` trả hash có thật | Đạt theo xác nhận của người dùng (không có hash lưu lại) |
| 0 yêu cầu thực thi không qua popup ví | Đạt theo xác nhận của người dùng; test đơn vị cho thấy bridge chỉ gọi provider của ví |
| Thu hồi phiên thì yêu cầu sau bị từ chối | Đạt ở test đơn vị và theo xác nhận của người dùng |
| Yêu cầu sai chain trả lỗi, không đổi mạng | Đạt ở test đơn vị và theo xác nhận của người dùng |
| Build và test pass | Đạt (319 test sau phase 6) |

## Checklist cho người dùng (cần ví của bạn)

Dùng Chrome có MetaMask, vì trình duyệt tích hợp không có extension. Dùng testnet Sepolia và một tài khoản thử.

1. Chạy `npm run dev`, mở `http://localhost:5173/#/bridge`, bấm Connect và kết nối MetaMask; chuyển MetaMask sang Sepolia.
2. Mở `https://react-app.walletconnect.com`, chọn Ethereum Sepolia, bấm Connect, bấm "Copy link".
3. Dán link vào bridge, bấm "Connect to dapp", kiểm tra thẻ yêu cầu rồi bấm Approve. Dapp phải hiện tài khoản của bạn.
4. Trong dapp, chạy `personal_sign`. Với "Review each request here first" đang bật (mặc định), thẻ "Sign a message" phải hiện trên trang bridge với nội dung tin nhắn dạng chữ; bấm "Send to wallet". MetaMask phải hiện popup; duyệt. Ghi lại chữ ký và kết quả xác minh mà dapp hiển thị.
5. Trong dapp, chạy `eth_sendTransaction`. Thẻ "Send a transaction" phải hiện người nhận, số tiền và dữ liệu; bấm "Send to wallet". MetaMask phải hiện popup; duyệt. Mở hash trên `https://sepolia.etherscan.io` và ghi lại.
6. Từ chối một yêu cầu trong MetaMask. Dapp phải nhận lỗi mã 4001.
7. Chuyển MetaMask sang Base Sepolia rồi chạy `personal_sign` trên Sepolia trong dapp. Dapp phải nhận lỗi mã 4901, và MetaMask không được tự đổi mạng.
8. Trong bridge, bấm Disconnect ở dapp vừa kết nối. Chạy lại `personal_sign` trong dapp; yêu cầu phải thất bại và MetaMask không hiện popup.
9. Ghi lại: mỗi lần ký hoặc gửi giao dịch ở bước 4 đến 7 đều có popup MetaMask.
10. Kết nối lại dapp, chạy `personal_sign` và bấm Reject trên thẻ của bridge. Dapp phải nhận lỗi mã 4001, và MetaMask không hiện popup.
11. Tắt "Review each request here first", chạy `personal_sign`. Không có thẻ nào trên bridge; MetaMask phải hiện popup ngay. Bật lại tùy chọn sau khi thử.

## Xác nhận của người dùng

Ngày 2026-11-17, người dùng cho biết đã chạy checklist trên và mọi bước đều đạt, kể cả phần ví điện thoại qua WalletConnect mà plan yêu cầu. Phase 5 được đóng theo xác nhận này. Không có chữ ký, hash giao dịch hay mã lỗi nào được lưu trong repo cho các bước 3 đến 11.
