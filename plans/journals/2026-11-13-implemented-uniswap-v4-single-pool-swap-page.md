---
title: Triển khai trang swap Uniswap v4 vào đúng một pool
date: 2026-11-13
summary: "Trang, unit test và test fork Base đều qua; đã sửa các lỗi review; còn kiểm tra ví thủ công"
---

# Triển khai trang swap Uniswap v4 vào đúng một pool

## Đã làm gì

Triển khai `plans/261113-0331-v4-single-pool-swap-page`: một trang Vite + React + wagmi/viem swap vào đúng một pool Uniswap v4 qua Universal Router bản gốc trên 22 chain. 23 unit test và 6 test end-to-end trên fork Base đều qua (`npm test`, `npm run test:fork`), và bản build thành công.

## Phát hiện

- Universal Router bản gốc nhận struct single-swap 5 trường (không có `minHopPriceX36`). Điều này giờ đã được chứng minh bằng các swap thật trên fork Base.
- viem cache `getBlockNumber` trong khoảng thời gian polling. Việc ghim các lần đọc vào số block đó trả về trạng thái pool từ trước một swap vừa mới vào block. Đã sửa bằng `cacheTime: 0`.
- Các tài khoản mặc định của anvil mang delegation EIP-7702 trên Base mainnet tới các contract sweeper. Trên fork, ETH hoàn lại cho chúng bị chuyển đi mất. Các test giờ dùng một tài khoản mới tạo.
- `TAKE_ALL(currency, amountOut)` đã khiến exact output bị khớp thiếu phải revert. Cảnh báo khớp thiếu đã định trước đó là sai và đã bị bỏ.
- File `.env` bị hỏng (một dòng bị nối thêm hai lần mà không có xuống dòng) khi ghi qua đường phê duyệt của hook quyền riêng tư. Kết quả là lỗi HTTP 401 từ QuickNode. File đã được ghi lại toàn bộ.
- RPC công khai không giữ lịch sử ở các block deploy PoolManager của Arbitrum, BSC và Arbitrum Sepolia. Các block đó được ghi là chưa xác minh lại, và Robinhood quét từ block 0.

## Review

Review độc lập tìm ra lỗi đua của báo giá cũ, revert của Quoter không được giải mã, nút "Send anyway" bỏ qua các điều kiện chặn, và thiếu SWEEP cho exact input native, cùng nhiều lỗi khác. Tất cả đã được sửa và có test bao phủ khi kiểm thử được.

## Bước tiếp theo

Swap thủ công bằng MetaMask trên fork và một swap WalletConnect từ điện thoại. Hiện chưa có gì được commit.

> Ghi chép lịch sử của công việc, không phải căn cứ lâu dài. Với các quyết định hiện tại hãy ưu tiên tài liệu, spec hoặc ADR.
