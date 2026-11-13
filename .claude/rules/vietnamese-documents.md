# Ngôn ngữ của tài liệu

Dùng file này khi viết plan, report, journal hoặc báo cáo cho người dùng.

## Quy tắc

- Viết bằng **tiếng Việt**: nội dung `plan.md`, các `phase-*.md`, báo cáo trong `plans/reports/`, journal trong `plans/journals/`, và mọi tin nhắn gửi cho người dùng.
- Giữ nguyên bằng tiếng Anh: tên file, đường dẫn, tên hàm/biến/kiểu, tên lệnh, mã lỗi, thông báo lỗi trích từ hệ thống, và thuật ngữ kỹ thuật quen dùng (ví dụ `PoolId`, `hookData`, `exact input`).
- Các khóa frontmatter (`title`, `status`, `priority`, `effort`...) giữ nguyên tiếng Anh vì công cụ `ak plan` đọc chúng; giá trị của `title` và `description` viết tiếng Việt.
- Tên thư mục plan vẫn là kebab-case tiếng Anh theo quy ước đặt tên (ví dụ `261113-0431-v2-v3-single-pool-swaps`).

## Không thuộc phạm vi

- Mã nguồn, tên biến, chú thích trong code, thông điệp commit và giao diện của trang vẫn dùng tiếng Anh, trừ khi người dùng yêu cầu khác.
- Các plan và báo cáo đã có trước quy tắc này không cần dịch lại.
