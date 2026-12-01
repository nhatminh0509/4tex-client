---
phase: 5
title: "Phase 5: Kiểm tra tổng thể"
status: completed
priority: P2
effort: "3h"
dependencies: [2, 3, 4]
---

# Phase 5: Kiểm tra tổng thể

## Overview

Kiểm tra toàn bộ 9 tool cùng menu mới trên dev server, rồi review code.

## Steps

1. Chạy `npm run typecheck`, `npm test` và `npm run build`. Sửa lỗi phát sinh, không được nới lỏng test.
2. Chạy thêm `npm run build:single`, vì bản build một file phải gói được các trang mới.
3. Kiểm tra trên dev server bằng trình duyệt:
   - Với từng tool: nhập input mẫu (lấy từ test vector của phase 2–4), kiểm kết quả, tải lại trang để xem input còn không, và xem console có lỗi không.
   - Menu: kiểm ở 1440px, ở dưới 1200px và ở 375px, ở cả theme sáng/tối và EN/VI.
   - SEO: tiêu đề tab của mỗi trang phải đúng dạng `<title> · 4tex`.
4. Review code bằng `/ak-code-review` trên phần thay đổi.
5. Nếu README có danh sách tool thì cập nhật. Hiện README chưa có danh sách này, nên nhiều khả năng không phải sửa gì.

## Todo

- [x] typecheck, test, build và build:single đều qua
- [x] Kiểm 9 trang trên trình duyệt
- [x] Kiểm menu ở 3 độ rộng, 2 theme và 2 ngôn ngữ
- [x] Code review và sửa các finding

## Success Criteria

Đạt mọi mục trong Success Criteria của `plan.md`, có ảnh chụp màn hình menu và ít nhất 3 trang tool làm bằng chứng.
