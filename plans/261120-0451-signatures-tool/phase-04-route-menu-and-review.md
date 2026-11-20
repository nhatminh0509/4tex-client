---
phase: 4
title: "Route, menu, i18n và review"
status: completed
priority: P2
effort: "2h"
dependencies: [3]
---

# Phase 4: Route, menu, i18n và review

## Mục tiêu

Nối trang Signatures vào app theo đúng ba bước ghi trong `src/tools.ts`, thêm bản dịch, rồi kiểm tra toàn bộ.

## File sửa

- Sửa: `src/lib/hash-route.ts` (variant `{ view: 'sign'; tab?: SignTab }`, parse và tạo `#/sign?tab=...`, `tab` mặc định bị bỏ khỏi URL)
- Sửa: `src/lib/hash-route.test.ts` (round-trip cho `#/sign` và `#/sign?tab=verify`)
- Sửa: `src/tools.ts` (entry `view: 'sign'`, label "Signatures", role `developer`, đặt sau Simulator)
- Sửa: `src/App.tsx` (render `SignaturesPage` với `chainId`, tab và `onTabChange`)
- Sửa: `src/lib/i18n-vi.ts` (chuỗi tiếng Việt cho mọi chuỗi mới của trang)
- Sửa: `src/tools.test.ts` nếu test đang liệt kê các tool
- Sửa: `README.md` (hiện chưa có danh sách tool theo tên; chỉ thêm nếu đến lúc làm đã có)

## Các bước

1. Thêm route và test round-trip.
2. Thêm entry trong `TOOLS` với `title` và `description` một câu.
3. Render trang trong `App.tsx`, đưa tab lên URL với `navigate(..., { replace: true })` như trang tx.
4. Thêm bản dịch tiếng Việt.
5. Cập nhật README nếu có danh sách tool.
6. Chạy toàn bộ kiểm tra và thử thủ công trên trình duyệt.
7. Review code (`ak-code-review`) cho các file mới.

## Kiểm tra

- `npm run typecheck`
- `npm test`
- Trình duyệt: `#/sign` có trong menu, đổi tab cập nhật URL, ký message và typed data bằng ví rồi verify ra Valid, Split hiện đúng các phần của chữ ký.

## Rollback

Các thay đổi chỉ thêm route và file mới. Muốn gỡ thì bỏ entry trong `TOOLS`, variant route và nhánh render trong `App.tsx`.
