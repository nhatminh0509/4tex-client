---
title: "Thêm 9 tool tiện ích cho dev web3"
description: "Hash, ABI encoder, Hex/bytes, Raw tx, CREATE/CREATE2, Storage slot, ENS, Merkle tree và Gas tracker trong 4tex; gom menu header theo nhóm"
status: completed
priority: P2
effort: "3d"
tags: [web3, tools, ui]
created: 2026-11-27
---

# Thêm 9 tool tiện ích cho dev web3

## Overview

Thêm 9 trang tool cho developer vào 4tex. Với 21 tool, menu header phẳng hiện tại sẽ quá dài, nên plan này gom bớt vào các menu thả xuống. Phạm vi lấy từ hợp đồng brainstorm đã được duyệt: [brainstorm-261127-0916-web3-dev-utility-tools.md](../reports/brainstorm-261127-0916-web3-dev-utility-tools.md).

## Các quyết định đã chốt

- **Menu header**: thêm trường `group` vào `Tool`. Header chỉ còn các tool chính (Swap, Explorer, Decoder, WC Bridge, Simulator, Signatures) và ba menu thả xuống:
  - **Encode**: Hash, ABI encoder, Hex/bytes, Raw tx.
  - **Address**: CREATE/CREATE2, Storage slot, ENS, Merkle tree, Pool address.
  - **Utils**: Gas tracker, Text case, Compare, Calculator, Convert, Epoch.

  Trang chủ vẫn liệt kê đủ mọi tool theo role. Đổi lại, 6 tool đang hiện thẳng trên header sẽ phải mở menu mới thấy.
- **ENS**: luôn đọc qua client của mainnet (`usePublicClient({ chainId: 1 })`), bất kể chain đang chọn. Mainnet đã có RPC mặc định trong `src/v4/chains.ts`, nên "thiếu RPC" thực chất là RPC không trả lời được. Khi đó trang báo lỗi kèm link tới `#/rpc`.
- **URL state**: các view mới dùng chung kiểu `query?: Readonly<Record<string, string>>`, giống `SignQuery`. Thêm một helper parse/serialize chung thay vì viết riêng cho từng tool.
- **Merkle tree**: tự viết theo thuật toán của `@openzeppelin/merkle-tree` (lá là `keccak256(keccak256(abi.encode(...)))`, sort từng cặp, sort lá) và test bằng vector cố định. Repo hiện chưa có package này, nên không thêm dependency.
- **ABI encoder**: dùng lại `parseArgs` trong `src/explorer/abi-args.ts` để parse giá trị theo types.

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Menu nhóm và routing chung](./phase-01-start.md) | Completed |
| 2 | [Tool encode: Hash, ABI, Hex/bytes, Raw tx](./phase-02-encode-tools.md) | Completed |
| 3 | [Tool địa chỉ: CREATE/CREATE2, Storage slot, Merkle](./phase-03-address-tools.md) | Completed |
| 4 | [Tool đọc chain: ENS, Gas tracker](./phase-04-chain-tools.md) | Completed |
| 5 | [Kiểm tra tổng thể](./phase-05-verification.md) | Completed |

Phase 1 phải xong trước. Phase 2, 3 và 4 độc lập với nhau, nhưng cùng sửa `src/tools.ts`, `src/lib/hash-route.ts`, `src/App.tsx` và `src/lib/i18n-vi.ts`, nên chạy tuần tự để tránh xung đột.

## Success Criteria

- [x] 9 tool mới mở được từ menu nhóm và từ trang chủ, ở cả EN và VI, mỗi tool có tiêu đề tab và SEO riêng.
- [x] Mỗi module mới trong `src/lib` có test với giá trị tham chiếu đã biết.
- [x] Input chính của mỗi tool được giữ trong URL và còn nguyên sau khi tải lại trang.
- [x] `npm run typecheck`, `npm test` và `npm run build` đều chạy qua.
- [x] Kiểm tra trong trình duyệt: mỗi trang cho kết quả đúng với input mẫu, không có lỗi console, và menu thả xuống dùng được ở cả màn rộng lẫn màn hẹp dưới 1200px.

## Non-goals

Không làm Key/mnemonic tool, vanity address, quét approval, multicall, backend, và không thêm dependency mới.

<!-- slug: web3-dev-utility-tools -->
