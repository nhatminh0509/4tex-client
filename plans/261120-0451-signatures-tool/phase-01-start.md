---
phase: 1
title: "Module EIP-712 từ ABI và tách chữ ký"
status: completed
priority: P1
effort: "5h"
dependencies: []
---

# Phase 1: Module EIP-712 từ ABI và tách chữ ký

## Mục tiêu

Viết các hàm thuần, không phụ thuộc React hay RPC, để đổi struct trong ABI thành EIP-712 `types`, dựng chuỗi `encodeType`, và tách chữ ký. Tất cả đều có unit test.

## File tạo / sửa

- Tạo: `src/explorer/eip712-from-abi.ts`
- Tạo: `src/explorer/eip712-from-abi.test.ts`
- Tạo: `src/explorer/signature-parts.ts`
- Tạo: `src/explorer/signature-parts.test.ts`

## Các bước

1. `listAbiStructs(abi: Abi): AbiStruct[]`: duyệt `inputs`/`outputs` của function, `inputs` của event và error. Lấy mọi tham số có `type` là `tuple` hoặc `tuple[...]`, đi đệ quy vào `components`. Mỗi mục gồm `name`, `source` (ví dụ `fillOrder.order`, để hiện trong dropdown) và `param`.
2. Đặt tên struct: lấy từ `internalType` bằng regex `^struct (?:[\w$]+\.)?([\w$]+)`, bỏ hậu tố mảng. Không có `internalType` thì dùng `<function>_<param>` (event/error cũng vậy). Chỉ giữ ký tự hợp lệ cho tên type EIP-712.
3. Bỏ trùng: hai tuple cùng tên và cùng danh sách field (tên + type) là một struct. Cùng tên mà khác field thì giữ cả hai, thêm hậu tố `_2` vào tên và ghi chú lý do trong `source`.
4. `typesForStruct(structs, primary): TypedDataTypes`: dựng `types` cho struct đã chọn và mọi struct nó dùng tới (đệ quy). Field tuple đổi thành tên struct con, giữ hậu tố mảng (`Fee[]`, `Fee[2]`). Không thêm `EIP712Domain` ở đây, phase 2 lo phần đó.
5. `encodeType(types, primaryType): string`: theo EIP-712, struct chính đứng đầu, các struct phụ thuộc xếp theo thứ tự chữ cái phía sau, ví dụ `Order(address maker,Fee fee)Fee(uint16 bps,address to)`.
6. `emptyMessage(types, primaryType)`: tạo object message mẫu với khóa đúng thứ tự field, giá trị rỗng, để editor JSON có sẵn khung.
7. `signatureParts(sig: Hex)`: dùng `parseSignature` và `signatureToCompactSignature` / `serializeCompactSignature` của viem. Trả về `r`, `s`, `v`, `yParity`, `compact`. Nhận cả chữ ký 65 byte lẫn 64 byte compact (dùng `parseCompactSignature` + `compactSignatureToSignature`). Input sai độ dài thì báo lỗi rõ ràng.

## Test

- ABI dạng JSON có `fillOrder((address maker,uint256 amount,(uint16 bps,address to) fee) order, bytes sig)` với `internalType` `struct IExchange.Order` / `struct IExchange.Fee`: `listAbiStructs` trả về `Order` và `Fee`. `typesForStruct(..., 'Order')` có đủ hai type.
- Digest của typed data sinh ra (qua `hashTypedData`) bằng digest của JSON viết tay cùng domain.
- `keccak256(toHex(encodeType(PermitTypes, 'Permit')))` bằng `0x6e71edae12b1b97f4d1f60370fef10105fa2faae0126114a169c64845d6126c9`.
- ABI thiếu `internalType` cho ra tên `fillOrder_order`. `tuple[]` cho ra `Fee[]`. Cùng tên khác field cho ra hậu tố `_2`.
- `signatureParts`: một test vector 65 byte và dạng compact của nó cho cùng r/s/yParity. Chữ ký 63 byte báo lỗi.

## Kiểm tra

- `npx vitest run src/explorer/eip712-from-abi.test.ts src/explorer/signature-parts.test.ts`

## Rủi ro

- Struct mà contract hash có thể khác tham số của function (TYPEHASH viết tay). Không sửa được ở đây. Phase 3 hiện `encodeType` để người dùng tự so.
