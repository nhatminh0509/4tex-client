---
phase: 1
title: "Phase 1: Menu nhóm và routing chung"
status: completed
priority: P1
effort: "4h"
dependencies: []
---

# Phase 1: Menu nhóm và routing chung

## Overview

Chuẩn bị chỗ cho 9 tool mới: gom header thành các menu thả xuống, và thêm một helper URL query dùng chung cho các view mới.

## Files

- Modify: `src/tools.ts`: thêm `group?: 'encode' | 'address' | 'utils'` vào `Tool`, export `TOOL_GROUPS` (id kèm label), và gán `group` cho Pool address, Text case, Compare, Calculator, Convert, Epoch.
- Modify: `src/components/app-header.tsx`: render các tool không có `group` dưới dạng link như hiện nay. Mỗi nhóm thành một nút mở menu (`aria-haspopup="menu"`, `aria-expanded`) chứa các link của nó. Nút có `aria-current` khi trang đang mở thuộc nhóm đó.
- Modify: `src/styles.css`: thêm style cho dropdown. Lưu ý `.main-nav` đang có `overflow-x: auto`, sẽ cắt mất menu bật ra, nên menu cần `position: fixed` (tính từ `getBoundingClientRect`) hoặc phải bỏ overflow ở màn rộng. Dưới 1200px vẫn phải dùng được, với vùng chạm 44px.
- Modify: `src/lib/hash-route.ts`: thêm `toolQuery(query)` và `toolQueryString(record)` (bỏ giá trị rỗng), dùng cho các view mới ở phase 2–4.
- Modify: `src/lib/i18n-vi.ts`: thêm nhãn tiếng Việt cho Encode, Address, Utils.
- Modify: `src/tools.test.ts`: kiểm tra mỗi `group` đều có trong `TOOL_GROUPS`, và mỗi tool chỉ xuất hiện một lần.
- Modify: `src/lib/hash-route.test.ts`: parse và serialize helper query giữ nguyên dữ liệu qua một vòng.

## Implementation Steps

1. Dùng lại `useDismissable` trong `src/components/ui.tsx` để đóng menu khi click ra ngoài hoặc nhấn Escape. Menu cũng tự đóng khi route đổi.
2. Giữ nguyên thứ tự trong `TOOLS`. Header tự tách tool theo `group` ngay lúc render, không cần một danh sách thứ hai.
3. Kiểm tra lại `explorer-search`, quick search và `home-page.tsx` vẫn liệt kê đủ tool, vì chúng đọc thẳng từ `TOOLS`.

## Todo

- [x] Kiểu `Tool.group` và `TOOL_GROUPS`
- [x] Dropdown trong header, có ARIA và đóng được bằng Escape hoặc click ra ngoài
- [x] CSS cho màn rộng và màn hẹp dưới 1200px
- [x] Helper `toolQuery` / `toolQueryString` kèm test
- [x] Nhãn tiếng Việt

## Success Criteria

`npm test` chạy qua. Trên dev server: header hiện 6 link và 3 nút nhóm, mỗi menu mở ra đúng tool của nhóm, và Escape đóng được menu.

## Risks

- Menu bị cắt vì `overflow-x: auto`: xử lý như ở bước CSS bên trên.
- Người dùng quen tìm Calculator hay Epoch trên header sẽ phải mở menu. Đây là trade-off đã ghi trong `plan.md`.
