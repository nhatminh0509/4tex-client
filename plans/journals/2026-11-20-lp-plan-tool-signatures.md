# Lập plan tool Signatures

Ngày 2026-11-20. Plan: `plans/261120-0451-signatures-tool/`.

## Bối cảnh

Người dùng muốn thêm một tool để sign message, sign typed data và verify chữ ký, và muốn chọn ABI để sinh typed data. Buổi `ak-advise` đã chốt phạm vi: sinh typed data từ dropdown struct trong ABI kèm address `verifyingContract`, đọc domain qua `eip712Domain()` có fallback và sửa được, verify cho EOA/1271/6492, xem hash, tách chữ ký, và chỉ ký bằng ví đã kết nối.

## Điểm đáng chú ý

- ABI không chứa EIP-712. Typed data được suy ra từ tuple và `internalType`, nên có thể lệch với `TYPEHASH` viết tay trên contract. Vì vậy panel hash có `encodeType` là phần cốt lõi.
- Viem 2.x export đủ `hashTypedData`, `hashDomain`, `hashStruct`, `getEip712Domain`, `verifyTypedData`, `isErc6492Signature`, các hàm compact signature, nhưng **không** export `encodeType`. Đã kiểm tra bằng `import('viem')`. Plan tự viết `encodeType` và test nó với `PERMIT_TYPEHASH`.
- ABI dựng sẵn trong `builtin-abis.ts` dùng `parseAbi` nên không có `internalType`. Dropdown chỉ lấy ABI từ library người dùng lưu.

## Tiếp theo

Thực hiện bằng `/ak-cook` theo 4 phase tuần tự.

## Triển khai (cùng ngày)

Đã làm xong 4 phase. Module mới: `eip712-from-abi.ts`, `typed-data.ts`, `eip712-domain.ts`, `verify-signature.ts`, `signature-parts.ts`, cùng trang `signatures-page.tsx` và route `#/sign`. Có hai chỗ khác plan: các hàm không cần RPC được tách sang `typed-data.ts`, và `readDomain` coi trường hợp revert là "không có `eip712Domain()`", vì viem chỉ nhận ra trường hợp contract trả về rỗng. Đã đối chiếu `domainSeparator` với USDC trên Base. Việc còn lại là ký thật bằng ví.
