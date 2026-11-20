---
title: "Tool Signatures: ký, verify và sinh EIP-712 từ ABI"
description: "Thêm tool Signatures vào 4tex để ký message và typed data bằng ví đã kết nối, sinh typed data từ một struct trong ABI đã lưu, verify chữ ký (EOA, EIP-1271, EIP-6492), xem các hash và tách chữ ký."
status: completed
priority: P2
effort: 2d
branch: develop
tags: [feature, frontend, web3, eip-712, signatures]
blockedBy: []
blocks: []
created: 2026-11-20
---

# Tool Signatures: ký, verify và sinh EIP-712 từ ABI

## Tổng quan

Thêm tool Signatures (route `#/sign`) với bốn tab: Message, Typed data, Verify, Split. Tab Typed data nhận JSON dán vào, hoặc sinh JSON từ ABI: người dùng chọn một ABI trong library, nhập địa chỉ `verifyingContract`, rồi chọn một struct trong dropdown liệt kê mọi tuple của ABI. Domain được đọc on-chain qua `eip712Domain()` (EIP-5267), nếu không có thì thử `name()`/`version()`, và mọi giá trị đều sửa được. Chỉ ký bằng ví wagmi đã kết nối. Phạm vi đã được xác nhận trong buổi `ak-advise` ngày 2026-11-20.

## Mục tiêu

| # | Mục tiêu | Ưu tiên |
|---|----------|---------|
| 1 | Ký message (`personal_sign`) và typed data (`eth_signTypedData_v4`) bằng ví đã kết nối | P1 |
| 2 | Sinh `types` + `primaryType` từ struct trong ABI (gồm struct lồng nhau), domain đọc on-chain | P1 |
| 3 | Verify message và typed data cho EOA, EIP-1271, EIP-6492, hiện address recover được | P1 |
| 4 | Hiện `hashMessage`, `encodeType`, `domainSeparator`, `structHash`, digest | P1 |
| 5 | Tách chữ ký ra r, s, v, yParity, compact EIP-2098 | P2 |

## Các phase

| # | Phase | Status |
|---|-------|--------|
| 1 | [Module EIP-712 từ ABI và tách chữ ký](./phase-01-start.md) | Completed |
| 2 | [Đọc domain và verify](./phase-02-domain-and-verify.md) | Completed |
| 3 | [Trang Signatures](./phase-03-signatures-page.md) | Completed |
| 4 | [Route, menu, i18n và review](./phase-04-route-menu-and-review.md) | Completed |

Các phase chạy tuần tự. Phase 1 và 2 là logic thuần có unit test, phase 3 dựng UI trên đó, phase 4 nối vào app.

## Quyết định đã chốt

- Struct được chọn từ dropdown, không tự đoán. Tên lấy từ `internalType` (`struct IExchange.Order` → `Order`); thiếu `internalType` thì đặt `<function>_<param>`.
- Chế độ "From ABI" chỉ điền JSON vào editor của chế độ "Paste JSON". Ký, hash và verify dùng chung một luồng trên JSON đó.
- Mọi phép hash, ký và verify EIP-712 dùng viem. Chỉ `encodeType` phải tự viết, vì viem 2.x không export nó (đã kiểm tra bằng `import('viem')`).
- Không nhập private key, không gửi transaction, không preset Permit/Permit2.

## Tiêu chí hoàn thành

- [x] `#/sign` mở được tool và có mục trong menu "For developers".
- [x] ABI có `fillOrder(Order,bytes)` (với `Order` chứa struct `Fee` lồng nhau) sinh ra typed data có digest bằng digest của JSON viết tay (unit test).
- [x] `keccak256(encodeType(...))` của `Permit` bằng `PERMIT_TYPEHASH` của EIP-2612 (unit test).
- [ ] Chữ ký từ ví verify ra hợp lệ và address recover khớp ví. Trên trình duyệt mới thử với chữ ký từ key anvil (ra Valid, EOA), chưa ký bằng ví thật.
- [x] Tách chữ ký và compact khớp với test vector (unit test).
- [x] `npm run typecheck` và `npm test` sạch.

<!-- slug: signatures-tool -->

## Ghi chú khi thực hiện

- `parseTypedData`, `domainType` và `typedDataHashes` nằm trong `src/explorer/typed-data.ts` thay vì `eip712-domain.ts`, vì chúng không phụ thuộc RPC. `eip712-domain.ts` chỉ còn `readDomain`.
- `getEip712Domain` của viem chỉ báo "không có hàm" khi contract trả về rỗng. Khi contract revert, `readDomain` cũng coi là không có hàm và chuyển sang fallback `name()`/`version()`. Lỗi RPC vẫn được báo ra.
- Đã kiểm tra trên trình duyệt với USDC trên Base: domain fallback cho ra `domainSeparator` bằng đúng `DOMAIN_SEPARATOR()` on-chain (`0x02fa72…834f`).
- Chưa thử ký thật bằng ví trong preview, vì preview không có ví.
- Sau phản hồi của người dùng, tab Typed data được làm lại thành 4 bước: nhập types (tự nhận dạng Solidity struct, chuỗi `encodeType`/TYPEHASH, JSON, hoặc object JavaScript copy từ code như `types: { … },`; hoặc lấy từ ABI), chọn primary type, điền form domain (có nút đọc từ `verifyingContract`), điền form message theo từng field (struct lồng nhau thành nhóm, mảng nhập JSON), rồi ký. Parser nằm ở `src/explorer/types-input.ts`.
- Theo yêu cầu của người dùng, đã bỏ hẳn chế độ "From ABI": ABI không cho biết tên type EIP-712, và dữ liệu ký thường là các tham số rời chứ không phải một tuple. Module `eip712-from-abi.ts` được thay bằng `eip712-types.ts`, chỉ giữ `encodeType`, `emptyMessage` và `normalizeStruct`. Ô chọn primary type giờ luôn hiện.
- Đã thêm tab Recover (`recoverSigner`), dùng chung phần nhập payload với Verify. Input của mọi tab (message, typed data, verify, recover, split) được ghi lên URL, nên tải lại hoặc chia sẻ link sẽ giữ nguyên dữ liệu. Đã kiểm tra trên trình duyệt cho tab Message, Verify và Recover. Chưa kiểm tra tay tab Typed data và Split sau khi sync.
- Lỗi "An internal error was received" khi ký typed data vẫn còn. Đã mô phỏng đường gọi của viem: payload `eth_signTypedData_v4` hợp lệ, số đã là chuỗi. Lỗi nằm phía ví (MetaMask SDK), chưa xác định được nguyên nhân. Đang chờ thông tin từ ví và console.
