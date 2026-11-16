---
title: Lập plan tính năng View transaction
date: 2026-11-13
summary: "Plan 5 phase cho tab xem tx đã decode, ABI từ người dùng/built-in/Sourcify/Blockscout/Etherscan/chữ ký"
---

# Lập plan tính năng View transaction

## Chuyện gì đã xảy ra

Đã lập plan `plans/261113-0901-view-transaction/` (5 phase) từ báo cáo brainstorm `plans/reports/brainstorm-261113-1557-view-transaction.md`. CLI tự đặt timestamp `0901` thay cho `1557` ở phần gợi ý.

Kiểm tra các API bên ngoài bằng curl có header `Origin`:
- Sourcify v2, Etherscan V2, openchain và 4byte đều trả `access-control-allow-origin: *`.
- Blockscout không ổn định: `base` và `arbitrum` trả 403 (thử thách Cloudflare), `optimism` trả 301, còn `eth`, `unichain` và các testnet Sepolia trả 200. Phase 1 có một spike chạy từ trình duyệt làm điểm chặn cho nguồn này.
- USDC trên Base là `ZeppelinOSProxy` (theo `proxyResolution` của Sourcify), không phải EIP-1967. Phần phát hiện proxy phải đọc thêm slot ZeppelinOS, và ưu tiên implementation do scan trả về.

## Quyết định

- Thứ tự nguồn ABI: user → built-in → Sourcify → Blockscout → Etherscan (cần key) → openchain/4byte (nhãn `guessed`).
- ABI người dùng dán thay thế hoàn toàn, không gộp với ABI từ scan.
- Call trace chỉ tải khi bấm "Load trace"; nếu RPC không hỗ trợ thì ghi nhớ trong phiên.
- Hash trong lịch sử swap và khung kết quả mở trang tx trong app, cạnh đó có icon mở explorer bên ngoài.
- Store ABI hook được tổng quát thành `src/lib/abi-store.ts` và vẫn đọc khóa cũ `v4-hook-abi:*`.

## Bước tiếp theo

Chạy `/ak-cook plans/261113-0901-view-transaction/plan.md`, bắt đầu bằng spike Blockscout của phase 1.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
