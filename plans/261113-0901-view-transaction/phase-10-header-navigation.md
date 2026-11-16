---
phase: 10
title: "Menu lên header và tên dự án"
status: completed
priority: P3
effort: "0.25d"
dependencies: [4]
---

# Phase 10: Menu lên header và tên dự án

## Goal

Đưa menu lên header cạnh tên dự án để app có chỗ cho nhiều tool khác sau này, thay cho thanh tab nằm trong từng trang. Phạm vi do người dùng yêu cầu ngày 2026-11-16.

## Files to Create / Modify

- Create: `src/tools.ts`: `APP_NAME` (`Dex Tools`), kiểu `Tool` và danh sách `TOOLS` (mỗi mục có `view`, `label`, `title`, `href(chainId)`), `pageTitle(view)`. Đây là nơi duy nhất khai báo tool: menu và tiêu đề tab trình duyệt đều đọc từ đây.
- Create: `src/components/app-header.tsx`: header gồm tên dự án (bấm về trang chủ), menu và phần mạng/ví.
- Modify: `src/components/wallet-bar.tsx` (`WalletBar` thành `WalletControls`: chỉ còn bộ chọn mạng và nút ví, không còn thẻ `header` và tên dự án), `src/App.tsx` (dùng `AppHeader`, bỏ thanh tab trong trang, đặt `document.title` theo tool), `src/wagmi.ts` (tên dApp hiện trong lời nhắc kết nối ví), `index.html` (tiêu đề và favicon), `src/styles.css`, `README.md`.

## Quyết định thiết kế

- **Tên dự án `Dex Tools`**, lấy theo tên package/thư mục; ký hiệu `DT`. Đổi tên sau này chỉ cần sửa `APP_NAME` (và favicon trong `index.html`).
- **Thêm tool mới = ba bước:** một biến thể trong kiểu `Route` và bộ parse ở `src/lib/hash-route.ts`, một mục trong `TOOLS`, và trang của tool trong `App.tsx`. Chưa làm registry hay lazy-load route vì mới có ba tool; khi có nhiều hơn thì nâng cấp tại `tools.ts`.
- **Mạng chọn ở header áp dụng cho mọi tool**, và link Transaction mang theo mạng đang chọn.
- **Mobile:** menu xuống hàng thứ hai dưới tên và các nút, cuộn ngang được khi có nhiều tool, mục menu cao tối thiểu 44px.
- **Tiêu đề tab trình duyệt** đổi theo tool (ví dụ `View a transaction · Dex Tools`).

## Verification

- `npm test` (151 test), `npm run typecheck`, `npm run build`, `npm run build:single`, `npm run test:fork` qua.
- Trên trình duyệt: header hiển thị tên, menu và mạng/ví; mục hiện tại được đánh dấu; chọn Ethereum thì link Transaction thành `#/tx?chain=1`; bấm tên dự án về trang chủ; không còn thanh tab trong trang; tiêu đề tab đổi theo tool; ở 375px (nền sáng và tối) tên nằm trên một dòng, menu ở hàng hai và không bị cuộn ngang.

## Todo

- [x] Danh sách tool và tên dự án ở một chỗ
- [x] Header mới, bỏ thanh tab trong trang
- [x] Tiêu đề tab trình duyệt theo tool, tên dApp khi kết nối ví
- [x] Kiểm tra desktop và mobile, README
