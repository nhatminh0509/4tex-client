---
phase: 2
title: "Đọc domain và verify"
status: completed
priority: P1
effort: "4h"
dependencies: [1]
---

# Phase 2: Đọc domain và verify

## Mục tiêu

Đọc EIP-712 domain của một contract on-chain, dựng type `EIP712Domain` đúng với các field contract dùng, tính các hash, và verify chữ ký cho cả EOA lẫn smart account.

## File tạo / sửa

- Tạo: `src/explorer/eip712-domain.ts`
- Tạo: `src/explorer/eip712-domain.test.ts`
- Tạo: `src/explorer/verify-signature.ts`
- Tạo: `src/explorer/verify-signature.test.ts`

## Các bước

1. `readDomain(client, address, chainId)`: gọi `getEip712Domain` của viem. Nếu thành công, chỉ giữ các field có bit bật trong `fields` (0x01 name, 0x02 version, 0x04 chainId, 0x08 verifyingContract, 0x10 salt) và trả về `source: 'eip5267'`. Nếu revert, đọc `name()` và `version()` bằng `readContract` (cái nào lỗi thì bỏ). Trả về `source: 'fallback'` với `chainId` lấy từ network đang chọn và `verifyingContract` là address đã nhập. Lỗi RPC thì trả về lỗi để UI hiện, không ném ra.
2. `domainType(domain)`: dựng danh sách field của `EIP712Domain` theo đúng thứ tự chuẩn (name, version, chainId, verifyingContract, salt), chỉ gồm các field có trong domain.
3. `typedDataHashes(typedData)`: trả về `encodeType` (từ phase 1), `domainSeparator` (`hashDomain`), `structHash` (`hashStruct` với `primaryType`), và `digest` (`hashTypedData`). Lỗi do JSON sai type hoặc thiếu field thì trả về thông báo lỗi.
4. `parseTypedDataJson(text)`: parse JSON (dùng `lib/json-bigint.ts` nếu cần giữ số lớn), kiểm tra có đủ `domain`, `types`, `primaryType`, `message`. Bỏ `EIP712Domain` khỏi `types` trước khi đưa vào viem nếu viem không cần nó.
5. `verifySignature({ client, address, signature, kind, payload })`: gọi `client.verifyMessage` hoặc `client.verifyTypedData`. Các hàm này xử lý EOA, EIP-1271 và EIP-6492. Gọi thêm `recoverMessageAddress` / `recoverTypedDataAddress` để hiện address recover được (bỏ qua nếu chữ ký không phải 65 byte, ví dụ chữ ký 6492). Xác định loại signer: address có code hay không (`getCode`), và chữ ký có hậu tố 6492 (`isErc6492Signature`) hay không.

## Test

- `readDomain` với client giả (stub `readContract`/`call`): trường hợp có `eip712Domain()` với `fields = 0x0f`, trường hợp revert rồi fallback `name()`/`version()`, trường hợp RPC lỗi.
- `domainType` bỏ `salt` khi không có và giữ đúng thứ tự.
- `typedDataHashes` cho ví dụ `Mail` trong spec EIP-712 ra đúng digest `0xbe609aee343fb3c4b28e1df9e632fca64fcfaede20f02e86244efddf30957bd2`.
- `verifySignature` với chữ ký tạo bằng `privateKeyToAccount` (chỉ trong test, key cố định của anvil) ra hợp lệ và recover đúng address. Đổi một byte thì ra không hợp lệ.

## Kiểm tra

- `npx vitest run src/explorer/eip712-domain.test.ts src/explorer/verify-signature.test.ts`

## Rủi ro

- Một số contract cũ hash domain với thứ tự field khác hoặc có field lạ. Domain vẫn sửa được trong JSON, nên người dùng tự chỉnh.
- Verify smart account cần RPC của đúng network. Dùng `usePublicClient({ chainId })` như các trang khác.
