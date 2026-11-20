---
phase: 3
title: "Trang Signatures"
status: completed
priority: P1
effort: "6h"
dependencies: [1, 2]
---

# Phase 3: Trang Signatures

## Mục tiêu

Dựng trang `SignaturesPage` với bốn tab, dùng lại các module của phase 1 và 2, ký bằng ví wagmi.

## File tạo / sửa

- Tạo: `src/components/signatures-page.tsx`
- Sửa: `src/styles.css` (chỉ khi cần class mới, ưu tiên dùng class có sẵn như `tx-tabs`, `decoded-table`, `tx-item`)

## Các bước

1. Khung trang: thanh tab theo mẫu `tx-tabs` trong `tx-view.tsx` (`role="tablist"`). Các tab là Message, Typed data, Verify, Split. Tab đang mở giữ trong state (phase 4 đưa lên URL).
2. **Message**: textarea, chọn kiểu "Text" hoặc "Hex (raw bytes)". Hiện `hashMessage` ngay khi gõ. Nút "Sign with wallet" gọi `wallet.signMessage({ message })` (với hex thì `{ raw }`). Kết quả gồm chữ ký, nút Copy, phần tách chữ ký (dùng lại component của tab Split) và nút "Verify this".
3. **Typed data**, chế độ "Paste JSON": editor JSON. Hiện lỗi parse, panel hash (`encodeType`, `domainSeparator`, `structHash`, digest, mỗi dòng dùng `ValueRow` + `CopyButton`), và nút ký gọi `wallet.signTypedData`.
4. **Typed data**, chế độ "From ABI": dropdown ABI từ `listAbis()` (theo dõi `useAbiStoreVersion`), ô address `verifyingContract`, dropdown struct từ `listAbiStructs`, ghi kèm `source`. Khi đủ ABI và address thì gọi `readDomain` và hiện nguồn domain ("read via eip712Domain()" hoặc "fallback name()/version()" hoặc lỗi). Message được nhập bằng form theo các field của struct, dùng lại `parseArgs(struct.components, texts)` và `placeholderFor` trong `abi-args.ts` (field struct con nhập JSON như các trang khác). Nút "Fill JSON" (hoặc tự điền khi thay đổi) ghi typed data đầy đủ vào editor của chế độ Paste rồi chuyển sang chế độ đó. Phần ký và hash chỉ chạy trên editor.
5. **Verify**: chọn Message hoặc Typed data. Các ô nhập là dữ liệu, chữ ký và address. Kết quả gồm Valid hoặc Invalid, address recover được, loại signer (EOA, contract 1271, 6492 chưa deploy). Nút "Verify this" ở hai tab ký điền sẵn các ô này.
6. **Split**: ô chữ ký, hiện r, s, v, yParity, compact, kèm Copy từng dòng. Lỗi độ dài hiện ngay dưới ô.
7. Ví: `useAccount` + `useWalletClient({ chainId })`. Chưa kết nối thì nút ký bị disable kèm chú thích. Ví đang ở network khác `domain.chainId` thì cảnh báo và đề nghị `useSwitchChain`, theo cách trong `swap-form.tsx`. Không có ô nhập private key ở bất cứ đâu.
8. Mọi chuỗi giao diện bằng tiếng Anh và bọc qua `useT()`.

## Kiểm tra

- `npm run typecheck`
- Chạy dev server bằng preview, mở trang (sau phase 4) để thử thủ công: ký message, ký typed data từ một ABI có struct, verify ra Valid.

## Rủi ro

- Ví từ chối `eth_signTypedData_v4` khi `domain.chainId` khác network đang kết nối. Cảnh báo ở bước 7 xử lý trường hợp này.
- Form từ ABI và editor JSON có thể lệch nhau. Quy tắc: editor là nguồn duy nhất cho ký và hash. Form chỉ ghi vào editor, không đọc ngược.
