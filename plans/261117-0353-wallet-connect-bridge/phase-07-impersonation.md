---
title: "Phase 7: Impersonation"
status: completed
---

# Phase 7: Impersonation

## Goal

Thêm chế độ giống impersonator.xyz vào bridge: dapp thấy một địa chỉ bất kỳ do người dùng nhập như ví đang kết nối, trên mạng đang chọn ở header. Bridge không có key cho địa chỉ đó, nên giao dịch được giả lập bằng `eth_call` từ địa chỉ đó và kết quả hiện trên trang; yêu cầu ký được hiển thị và từ chối. Dapp luôn nhận câu trả lời (mã 4001 kèm kết quả giả lập).

Người dùng yêu cầu ngày 2026-11-17, sau phase 6.

## Requirements

- [x] Chọn chế độ trên trang bridge: ví đang kết nối hoặc impersonate một địa chỉ; địa chỉ được nhớ trong trình duyệt.
- [x] Dapp thấy địa chỉ impersonate và chain đang chọn ở header; đổi địa chỉ hoặc chain thì các phiên nhận `accountsChanged`/`chainChanged`.
- [x] Mọi kiểm tra của bridge (phiên, method, chain, địa chỉ ký) vẫn áp dụng như với ví thật.
- [x] `eth_sendTransaction`: giả lập bằng `eth_call` trên state mới nhất, kèm ước tính gas, tên hàm (nếu đặt tên được) và lý do revert đã giải mã; không bao giờ gửi.
- [x] `personal_sign`, `eth_signTypedData_v4`: hiển thị nội dung, từ chối ký.
- [x] Nhật ký giả lập trên trang (tối đa 50 mục, có nút Clear); bước duyệt trên app (phase 6) vẫn áp dụng, nút đổi thành "Simulate"/"Continue".

## Files

- Create: `src/bridge/simulate.ts`, `src/bridge/impersonation.ts` và test tương ứng
- Modify: `src/bridge/bridge-store.ts` (chọn ví thật hoặc ví ảo cho mỗi yêu cầu, chain của app, đồng bộ phiên)
- Modify: `src/components/bridge-page.tsx` (chọn chế độ, ô nhập địa chỉ, nhật ký giả lập, nội dung thẻ theo chế độ)
- Modify: `README.md`

## Kết quả (2026-11-17)

- 330 test (thêm 11), typecheck và build pass.
- Với dapp mẫu `react-app.walletconnect.com` trên Sepolia, impersonate `0xd8dA…6045`: dapp hiện đúng địa chỉ và số dư của địa chỉ đó; `personal_sign` hiện thẻ duyệt với tin nhắn dạng chữ, sau đó dapp nhận mã 4001 và nhật ký ghi "Signature refused"; Disconnect trên bridge đưa dapp về màn hình chọn chain.
- `eth_sendTransaction` từ dapp mẫu không tới được bridge: dapp gọi RPC Sepolia của chính nó để dựng giao dịch và nhận lỗi 400 (lỗi phía dapp mẫu). Phần giả lập được kiểm tra trực tiếp với RPC Sepolia của app: chuyển 0,01 ETH thành công (gas 21.000); chuyển USDC vượt số dư revert với `Error(ERC20: transfer amount exceeds balance)`; nhật ký hiện tên hàm `transfer(address,uint256)` và lý do revert.
- Chưa có: thay đổi số dư tài sản (cần `eth_simulateV1`, không phải RPC nào cũng hỗ trợ) và nhập tên ENS.
