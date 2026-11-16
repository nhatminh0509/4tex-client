---
title: Triển khai tính năng View transaction
date: 2026-11-13
summary: Tab Transaction kiểu explorer với ABI từ người dùng/built-in/Sourcify/Blockscout/Etherscan/chữ ký và call trace khi RPC hỗ trợ; đã sửa sau review
---

# Triển khai tính năng View transaction

## Chuyện gì đã xảy ra

Đã triển khai `plans/261113-0901-view-transaction/` đủ 5 phase, rồi làm lại giao diện theo bố cục trang tx của Etherscan theo yêu cầu của người dùng.

Các lỗi chỉ lộ ra khi chạy thật:
- Cache scan dùng chung bị gắn với `AbortSignal` của react-query, nên một query bị hủy (StrictMode/refetch) đã cache kết quả "không có ABI" cho những contract đã verify trên Sourcify. Bài học: cache dùng chung không được phụ thuộc vào signal của một caller.
- RPC public của Base từ chối `debug_traceTransaction` bằng HTTP 401 `rejected due to request filter settings`, không phải "method not found".
- Struct lồng nhau (`poolKey` trong action của `V4_SWAP`) bị bóp thành cột rất hẹp trong layout lưới hai cột.

Review độc lập tìm ra 2 lỗi High (trace của tx trước hiện dưới tx sau vì `keepPreviousData`; ABI dán sai định dạng làm hỏng cả trang) và một lỗi cache giữ lỗi tạm thời. Cả ba đã được sửa và có test.

## Quyết định

- Đọc slot proxy chỉ khi không explorer nào biết contract (explorer đã báo implementation của proxy đã verify).
- Coi 404 và "unverified" là câu trả lời chắc chắn; mọi lỗi khác thì throw và không cache.
- Lý do revert lấy từ trace khi trace đã tải; nếu không thì từ replay ở block trước, kèm ghi chú khi replay không revert.

## Bước tiếp theo

- Người dùng chọn hướng cho mục #6 (ABI hook từ swap form có nên thay thế ABI đã verify hay không).
- Commit khi người dùng đồng ý.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
