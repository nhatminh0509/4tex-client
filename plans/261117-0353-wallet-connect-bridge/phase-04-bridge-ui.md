---
title: "Phase 4: Bridge UI"
status: completed
---

# Phase 4: Bridge UI

## Goal

Tool `Wallet Connect Bridge` có trang riêng: ô dán URI, dialog duyệt đề xuất phiên, danh sách phiên với nút ngắt, và form metadata ví tùy chỉnh. Tool hiện trên home và trong tìm kiếm.

## Requirements

- [x] Route `#/bridge` mở trang; tiêu đề tab là "Wallet Connect Bridge · 4tex".
- [x] Mục trong `TOOLS` có vai trò `developer`, nên hiện trong nhóm For developers và trong All tools; tìm được bằng ô search.
- [x] Dialog duyệt hiển thị tên, origin, icon, chain, method dapp yêu cầu, và ghi rõ đây là metadata do dapp tự khai.
- [x] Form metadata ví tùy chỉnh (tên, URL, icon URL) có ghi chú "không xác thực"; lưu trong localStorage.
- [x] Trang không hiện QR của app; chỉ có ô dán URI.

## Files

- Modify: `src/lib/hash-route.ts` (thêm variant `bridge`, parser và `routeHref`)
- Modify: `src/lib/hash-route.test.ts` (test route mới)
- Modify: `src/tools.ts` (mục `Wallet Connect Bridge`, `roles: ['developer']`)
- Modify: `src/App.tsx` (nhánh render trang bridge)
- Create: `src/components/bridge-page.tsx`
- Create: `src/lib/bridge-metadata.ts` (đọc và ghi metadata tùy chỉnh, có try/catch)
- Modify: `src/styles.css` (chỉ thêm class cần thiết, dùng lại `.card`, `.input`, `.btn`)
- Modify: `README.md` (dòng trong bảng tool)

## Implementation Steps

1. Thêm route `bridge` theo đúng mẫu `decode` trong `hash-route.ts`, kèm test.
2. Thêm mục vào `TOOLS` và nhánh render trong `App.tsx`. Trang home tự hiện mục này nhờ registry.
3. Viết `bridge-page.tsx`: ô dán URI, danh sách đề xuất chờ duyệt, danh sách phiên, form metadata.
4. Viết `bridge-metadata.ts` với đọc/ghi localStorage bọc try/catch; giá trị mặc định là tên app.
5. Cập nhật README: một dòng trong bảng tool và ghi chú ngắn về việc app không giữ key.

## Todo

- [x] Route và test route.
- [x] Mục trong `TOOLS` và nhóm vai trò.
- [x] Trang bridge với ô dán URI và dialog duyệt.
- [x] Form metadata tùy chỉnh.
- [x] README.

## Success Criteria

- Trang mở được từ home và từ tìm kiếm "bridge".
- Dialog duyệt hiển thị đủ tên, origin, chain, method trong test UI hoặc kiểm tra thủ công.
- Trang không có ảnh QR của app.
- `npm run build` pass.

## Kết quả (2026-11-17)

- Route `#/bridge`, mục `Bridge` trong `TOOLS` (tiêu đề "Wallet Connect Bridge", vai trò `developer`), test route. Trang home tự hiện tool trong For developers và All tools.
- `src/App.tsx`: nạp `BridgePage` bằng `lazy()`; trang dùng cột hẹp như trang swap. Bundle chính giảm từ 613 kB xuống 474 kB; WalletKit nằm trong chunk riêng `bridge-page` (660 kB) chỉ tải khi mở trang.
- `src/components/bridge-page.tsx`: trạng thái ví đang kết nối (kèm nút Connect), ô dán link `wc:`, thẻ yêu cầu kết nối, danh sách dapp đã kết nối với nút Disconnect, form metadata.
- Đổi so với plan: yêu cầu kết nối hiện dưới dạng thẻ nổi bật trên trang, không dùng `Modal`. `Modal` đóng khi bấm ra ngoài hoặc nhấn Escape, nên dễ vô tình từ chối hoặc bỏ sót yêu cầu. Thẻ hiện tên, URL dapp tự khai, origin do Verify API thấy, nhãn xác minh (Verified, Unverified, Domain mismatch, Known scam), chain và method. Nút Approve bị khóa khi chưa kết nối ví, khi bridge không phục vụ được yêu cầu, hoặc khi domain bị đánh dấu scam.
- `src/lib/bridge-metadata.ts`: đọc/ghi localStorage có try/catch, kiểm tra tên (tối đa 64 ký tự), URL và icon phải là http(s). Metadata mới áp dụng khi tải lại trang, vì WalletKit chỉ khởi tạo một lần; form ghi rõ điều này.
- README: thêm dòng Wallet Connect Bridge trong bảng tool.
- Kiểm tra trên trình duyệt (cổng 5175): home có Bridge trong For developers và All tools; tiêu đề tab đúng; WalletKit khởi động với project ID trong `.env`, không có lỗi console; link sai hiện lỗi; URL metadata sai hiện lỗi; lưu và Reset hoạt động; màn hình 375px không cuộn ngang.
- Test: 303 test, typecheck và build pass.
- Chưa kiểm tra: luồng ghép cặp với dapp thật và duyệt yêu cầu; thuộc phase 5.
