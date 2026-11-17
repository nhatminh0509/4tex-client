---
title: "Phase 6: Request review"
status: completed
---

# Phase 6: Request review

## Goal

Sau khi dapp đã kết nối, mỗi yêu cầu ký hoặc gửi giao dịch dừng lại trên trang bridge để người dùng duyệt hoặc từ chối trước khi tới ví. Có tùy chọn tắt bước này; khi tắt, yêu cầu đi thẳng tới ví, và ví gốc vẫn luôn hỏi lại.

Yêu cầu này được người dùng thêm vào ngày 2026-11-17, sau khi phase 1 đến 4 đã xong.

## Requirements

- [x] Chỉ các yêu cầu sẽ tới ví mới chờ duyệt; `eth_accounts`, `eth_requestAccounts`, `eth_chainId` và các yêu cầu bị bridge từ chối không bao giờ chờ.
- [x] Từ chối trên bridge trả lỗi 4001 cho dapp và ví không thấy yêu cầu.
- [x] Sau khi duyệt, yêu cầu được kiểm tra lại với trạng thái ví mới nhất, vì tài khoản hoặc chain có thể đã đổi trong lúc chờ.
- [x] Ngắt phiên (từ bridge hoặc từ dapp) từ chối mọi yêu cầu đang chờ của phiên đó.
- [x] Thẻ duyệt hiện mô tả dễ đọc: tin nhắn ký dạng chữ khi là UTF-8 hợp lệ, typed data theo type/domain/contract/chain, giao dịch theo người nhận/số tiền/dữ liệu/gas, kèm yêu cầu gốc.
- [x] Tùy chọn bật/tắt lưu trong trình duyệt, mặc định bật, áp dụng cho yêu cầu kế tiếp.

## Files

- Modify: `src/bridge/forward.ts` (tham số `review`, kiểm tra lại sau khi duyệt; nhận hàm lấy ví thay vì đối tượng ví)
- Modify: `src/bridge/sessions.ts` (hàng đợi `requests`, `approveRequest`, `rejectRequest`, từ chối khi ngắt phiên)
- Modify: `src/bridge/bridge-store.ts`, `src/components/bridge-page.tsx`, `src/styles.css`
- Create: `src/bridge/describe.ts`, `src/lib/bridge-review.ts` và test tương ứng

## Kết quả (2026-11-17)

- 319 test (thêm 16), typecheck và build pass.
- Test bắt được một lỗi trước khi giao: byte không phải UTF-8 (ví dụ hash 32 byte) bị giải mã thành ký tự `�`. Đã sửa bằng `TextDecoder` chế độ `fatal`; hash giờ hiện nguyên dạng hex.
- Trình duyệt: công tắc bật/tắt hoạt động, lưu `bridge-review-requests=off` khi tắt và xóa khi bật lại, không có lỗi console.
- Chưa kiểm tra trên trình duyệt: thẻ duyệt yêu cầu, vì cần ví đã kết nối. Đã thêm vào checklist trong báo cáo kiểm thử.
