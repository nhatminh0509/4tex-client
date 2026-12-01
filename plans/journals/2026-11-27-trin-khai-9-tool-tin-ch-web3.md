---
title: Triển khai 9 tool tiện ích web3
date: 2026-11-27
summary: "Menu nhóm, route chung và 9 trang tool mới đã qua test, build và kiểm trên trình duyệt"
---

# Triển khai 9 tool tiện ích web3

# Triển khai 9 tool tiện ích web3

Đã xong plan `plans/261127-0222-web3-dev-utility-tools/`.

- Header có 3 menu thả xuống (Encode, Address, Utils). Menu dùng `position: fixed`, vì `.main-nav` có `overflow-x: auto` và sẽ cắt mất menu. Có một lỗi CSS đã sửa: `.settings-menu` khai báo sau nên đè độ rộng của `.nav-menu`, làm menu tràn khỏi màn 375px.
- 9 view mới dùng chung một kiểu route (`INPUT_TOOL_VIEWS`, `ToolQuery`) và hook `useToolInput` để giữ input trong URL. Lúc đầu, type guard đặt trên `route.view` không thu hẹp được kiểu của cả `route`, nên phải dùng `isInputToolRoute(route)`.
- Merkle tree khớp root `0xd4dee0be…` trong README của OpenZeppelin, nên không cần tải package về để đối chiếu. viem không export `compareBytes`, nên hash được so sánh dưới dạng chuỗi hex chữ thường (cùng độ dài).
- Các test vector của EIP-1014, EIP-7201 và CREATE đều khớp.
- Lệch so với plan: Raw tx dẫn sang Decoder thay vì decode calldata ngay trong trang. Việc đọc slot ERC-1967 được kiểm trên Aave Pool ở Base thay vì USDC mainnet. Phần review là tự review, chưa chạy `/ak-code-review`.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
