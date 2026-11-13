---
title: Triển khai swap Uniswap v2 và v3 vào đúng một pool
date: 2026-11-13
summary: "Swap v2/v3 chạy trên fork Base; review thấy factory v2 trên Sepolia không khớp, đã tắt v2 ở đó"
---

# Triển khai swap Uniswap v2 và v3 vào đúng một pool

## Đã làm gì

Triển khai `plans/261113-0431-v2-v3-single-pool-swaps`. Dán một địa chỉ 20 byte thì trang nhận diện pool v2 hoặc v3, đối chiếu với factory chính thức, và swap qua Universal Router bản gốc, kèm nút chuyển native/wrapped. 40 unit test, 15 test fork Base và bản build đều qua.

## Phát hiện

- Router bản gốc nhận input V2/V3 5 trường, đã được chứng minh bằng các swap thật trên fork Base trước khi làm bất kỳ giao diện nào.
- Exact output của v2 có thể giao nhiều hơn một chút so với yêu cầu vì module v2 của router tính lại đầu ra từ số dư của pair.
- v3 có trên 20 chain, không phải 16: một số trang tài liệu v3 cũng liệt kê một cột Sepolia.
- Router trên Sepolia dùng factory v2 khác với địa chỉ trong tài liệu Uniswap. Dán một pair theo factory trong tài liệu sẽ hiện báo giá của nó nhưng lại swap vào pair khác. v2 bị tắt trên Sepolia cho đến khi người dùng chọn dùng factory của router.
- Cấp tiền cho test fork: các tài khoản mặc định của anvil mang sweeper EIP-7702 trên Base, nên các test dùng một tài khoản mới tạo.

## Bước tiếp theo

Quyết định có bật lại v2 trên Sepolia bằng factory của router hay không. Bổ sung test fork cho v2 trả bằng native và exact input nhận native. Hiện chưa có gì của đợt này được commit.

> Ghi chép lịch sử của công việc, không phải căn cứ lâu dài. Với các quyết định hiện tại hãy ưu tiên tài liệu, spec hoặc ADR.
