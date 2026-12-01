---
title: Lập plan Smart swap với whitelist pool
date: 2026-11-30
summary: "Chốt phạm vi tool Smart swap: whitelist local/global, tự tìm đường ≤4 chặng, xếp hạng theo giá"
---

# Lập plan Smart swap với whitelist pool

Người dùng muốn một tool swap mới: giữ sẵn một whitelist pool, rồi để app tự dựng đường swap có giá tốt nhất. Phạm vi được chốt qua `ak-advise`, sau đó lập plan 5 phase.

Các quyết định:

- Làm tool riêng (`#/smart-swap`), không gộp vào trang Swap, vì trang Swap đã chứa cả swap một pool lẫn multi-hop nhập tay.
- Whitelist đi theo mẫu local/global của sổ địa chỉ: thêm tab `pool_whitelist` vào Apps Script hiện có, ghi cần TOKEN. Mỗi pool lưu `hookData` mặc định và metadata `PoolRef`, để mở trang không phải gọi `detectPool` cho từng pool.
- Không giới hạn số pool, đường tối đa 4 chặng, chỉ một đường (không chia lệnh), không trừ gas khi xếp hạng. Khi có hơn 50 đường thì lọc trước theo tỉ giá spot.
- Ở hai đầu, ETH và WETH được gộp làm một token khi tìm đường, vì `resolveRoute` không nối ETH↔WETH ở chặng đầu.
- Quote dùng chung đoạn trùng nhờ một `cache` tuỳ chọn trong `quoteRoute`, thay vì viết một bộ quote dạng cây riêng.
- `RouteForm` giữ `mode` và `amountText` nội bộ, nên phải thêm prop controlled. Đây là thay đổi duy nhất chạm vào code đang chạy.
- Metadata trên sheet có thể bị sửa tay, nên trước khi swap phải chạy `detectPool` lại cho các pool của đường đã chọn.

Plan: `plans/261130-0804-smart-swap-whitelist-auto-route/`.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
