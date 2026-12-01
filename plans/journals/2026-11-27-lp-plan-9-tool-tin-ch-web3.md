---
title: Lập plan 9 tool tiện ích web3
date: 2026-11-27
summary: "Chốt phạm vi và quyết định menu nhóm, ENS qua mainnet"
---

# Lập plan 9 tool tiện ích web3

# Lập plan 9 tool tiện ích web3

Người dùng chọn 9 tool: Hash, ABI encoder, Hex/bytes, Raw tx, CREATE/CREATE2, Storage slot, ENS, Merkle tree và Gas tracker. Không làm Key/mnemonic tool.

Các quyết định:

- Với 21 tool, header phẳng sẽ quá dài. Vì vậy thêm `Tool.group` và ba menu thả xuống: Encode, Address, Utils. Sáu tool cũ (Pool address, Text case, Compare, Calculator, Convert, Epoch) chuyển vào menu.
- ENS luôn đọc qua client của mainnet. Mainnet đã có RPC mặc định, nên lỗi thực tế là RPC không trả lời được; khi đó trang báo lỗi kèm link tới `#/rpc`.
- Merkle tree tự viết theo `StandardMerkleTree` của OpenZeppelin, không thêm dependency. Test dùng hằng số lấy từ thư viện gốc.
- ABI encoder dùng lại `parseArgs` trong `src/explorer/abi-args.ts`.

Plan: `plans/261127-0222-web3-dev-utility-tools/`.

> Historical work record — not durable authority. Prefer docs/specs/ADRs for current decisions.
