---
title: Triển khai Smart swap với whitelist pool
date: 2026-11-30
summary: "Đã xong tool Smart swap; phát hiện fork test multihop cũ bị chập chờn"
---

# Triển khai Smart swap với whitelist pool

Đã triển khai đủ 5 phase của plan `261130-0804-smart-swap-whitelist-auto-route`.

Những điểm đáng nhớ:

- Quote dùng chung các chặng trùng nhau bằng một `cache` tuỳ chọn trong `quoteRoute`, không phải một bộ quote dạng cây riêng. Key gồm pool, chiều swap, mode, số lượng và hookData, nên exactIn tự dùng chung đoạn đầu và exactOut tự dùng chung đoạn cuối. Fork test xác nhận: hai đường TKA→USDC có chung chặng v4 chỉ tốn 3 lần quote thay vì 4.
- `findPaths` duyệt theo từng độ sâu, nên khi bị cắt thì vẫn giữ các đường ngắn. ETH và WETH dùng chung một key token, để đường không đi vòng qua twin của chính nó.
- Bước kiểm tra lại trước khi swap chỉ coi `PoolInputError` là pool không khớp. Lỗi RPC hiện "không kiểm tra được", để mạng chập chờn không bị báo nhầm thành whitelist sai.
- `RouteForm` nhận thêm prop `amount` controlled và `initialNative`. Trang Swap cũ không truyền hai prop này nên hành vi giữ nguyên.
- Fork test `multihop.fork.test.ts` fail ngẫu nhiên một test mỗi lần chạy, kể cả trên `route.ts` của HEAD: simulate thì pass nhưng giao dịch gửi lên lại revert. Lỗi này có từ trước, chưa xử lý.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
