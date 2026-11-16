---
phase: 9
title: "Thư viện ABI có tên và gán alias cho contract"
status: completed
priority: P2
effort: "0.5d"
dependencies: [6]
---

# Phase 9: Thư viện ABI có tên và gán alias cho contract

## Goal

Đổi mô hình lưu ABI theo yêu cầu của người dùng ngày 2026-11-16: không lưu ABI riêng cho từng contract nữa. ABI luôn được lưu riêng, có tên, trong thư viện. Contract muốn dùng ABI thì chọn một ABI đã thêm và gán alias, hoặc thêm một ABI mới rồi gán luôn trong một bước. Mô hình này thay thế cách lưu "ABI theo contract" và "ABI không gắn contract" của phase 6.

## Mô hình dữ liệu

- **Thư viện:** `abi-lib:<id>` → `{ id, name, abi }`. `id` không đổi (tên có thể đổi) nên alias không bị hỏng khi đổi tên hoặc sửa nội dung. Tên là duy nhất, không phân biệt hoa thường. Bản ghi kiểu cũ `abi-lib:<tên>` (không có `id`) vẫn đọc được: `id` lấy từ phần đuôi của khóa.
- **Alias:** `abi-bind:<chainId>:<address>` → `id` của ABI. Một ABI có thể được nhiều contract dùng; đổi ABI thì đổi cho tất cả.
- **Chuyển dữ liệu cũ** (`migrateLegacyAbis`, chạy một lần khi mở trang, trước lần vẽ đầu): mỗi ABI lưu theo contract (`abi:*` và `v4-hook-abi:*`) thành một ABI trong thư viện cùng một alias; các contract có cùng nội dung ABI dùng chung một ABI; tên lấy theo tên contract nếu đã biết (không thì `ABI 0x…… (Mạng)`), được đánh số khi trùng; khóa mới thắng khóa cũ; bản nháp không parse được bị bỏ vì không decode được gì.
- **Decode theo selector:** `libraryAbi(chainId)` gộp mọi ABI trong thư viện (không cần được gán cho contract nào, không phụ thuộc mạng), các ABI đã gán cho contract trên mạng đang xem đứng trước.
- **Dấu vân tay ABI** (khóa cache của trang tx) gồm cả thư viện và alias.

## Files to Create / Modify

- Rewrite: `src/lib/abi-store.ts` (`listAbis`, `getAbiRecord`, `saveAbiRecord`, `abiNameTaken`, `removeAbiRecord`, `bindAbi`, `unbindAbi`, `boundAbiId`, `listBindings`, `loadAbi`, `loadAbiRecord`, `useBoundAbi`, `migrateLegacyAbis`; `parseAbiText`, thông báo thay đổi và dấu vân tay giữ nguyên). Bỏ `saveAbiText`, `loadAbiText`, `listStoredAbis`, `listGenericAbis`, `saveGenericAbi`, `removeGenericAbi`.
- Modify: `src/explorer/abi-library.ts` (gộp theo mô hình mới), `src/main.tsx` (chạy chuyển dữ liệu trước khi vẽ).
- Create: `src/components/abi-assign.tsx` (`AbiAssignForm`: chọn ABI đã thêm hoặc thêm mới rồi gán, bỏ alias; `AbiInput`: hiện ABI đang dùng và nút Change / + Add ABI).
- Rewrite: `src/components/abi-library.tsx` (trang `#/abis`: thêm/sửa/xóa ABI kèm số contract đang dùng, form gán ABI cho contract, danh sách contract với ô chọn ABI đổi tại chỗ và nút Remove alias, tìm kiếm).
- Modify: `src/components/tx-view/abi-input.tsx` (hộp thoại dùng `AbiAssignForm`), `tx-view.tsx` (chữ ở tab Contracts), `src/components/swap-form.tsx` (ô Hook ABI thành chọn/thêm ABI cho hook; không còn tự lưu nháp từng phím).

## Quyết định thiết kế

- **"Alias" hiểu là việc gán contract → ABI** ("contract muốn gắn ABI thì chọn và alias những ABI đã thêm, hoặc thêm mới rồi gán alias").
- **Xóa ABI đang được dùng:** xóa luôn các alias của nó, nút xác nhận ghi rõ "Confirm delete (and N aliases)". Alias trỏ tới ABI không còn tồn tại được coi là không có ABI và hiện cảnh báo trên trang ABIs.
- **ABI hỏng:** vẫn hiện trong thư viện kèm lý do để sửa hoặc xóa, không được chọn để gán.
- **Ô Hook ABI ở swap form:** trước đây là textarea tự lưu từng phím vào khóa theo hook; giờ gán ABI bằng chọn/thêm một cách tường minh, cùng thành phần với trang tx.

## Nhãn tên ABI (bổ sung ngày 2026-11-16)

Nội dung đã decode bằng ABI của người dùng (ABI gán cho contract, hoặc ABI trong thư viện khớp theo selector) được gắn nhãn bằng **tên ABI** thay cho "Your ABI"/"Your ABIs", ở Input, Logs, Trace, call lồng nhau, nhãn cạnh contract ở Overview và tab Contracts; tooltip ghi rõ là ABI được chọn cho contract hay khớp theo selector. Cạnh nội dung đó không hiện nút "+ Add ABI" nữa. Kết quả decode mang thêm `selector` và `abiName`; `libraryAbiName(chainId, selector)` cho biết ABI nào trong thư viện chứa selector (ABI gắn với contract trên mạng đang xem đứng trước), `ResolvedAbi.abiName` là tên ABI gán cho contract. Nút ở tab Contracts & ABI vẫn còn, vì đó là nơi gán ABI cho contract. Log/call còn "Guessed" hoặc chưa decode thì vẫn có nút.

## Verification

- `npm test` (151 test, gồm CRUD thư viện, đổi tên giữ id, tên duy nhất, ABI kiểu cũ không có id, alias nhiều-một, xóa ABI kéo theo alias, chuyển dữ liệu cũ: gộp ABI giống nhau, đánh số tên, khóa mới thắng, bỏ bản nháp hỏng, chạy lại an toàn), `npm run typecheck`, `npm run build`, `npm run build:single`, `npm run test:fork` đều qua.
- Trên trình duyệt: tạo sẵn dữ liệu kiểu cũ (hai contract cùng ABI, một ABI hook, một bản nháp hỏng, một ABI không gắn contract kiểu cũ) rồi tải lại: thành 3 ABI (một ABI dùng bởi 2 contract) cùng 3 alias, khóa cũ biến mất. Trên tx Multicall3 thật: thư viện trống thì form mặc định "Add a new ABI" và "Use an ABI I added" bị khóa; thêm tên + JSON và gán cho pool đầu trong một bước; pool thứ hai chọn ABI đã có trong danh sách. Trên trang ABIs: tên trùng bị chặn, dán nguyên artifact chỉ lưu phần ABI, đổi ABI của một contract ngay trong danh sách, Remove alias, xóa ABI đang dùng. Ở swap form với pool v4 có hook thật: ô Hook ABI gán được ABI cho hook và hiện "(N errors)".

## Risks

- Dữ liệu cũ được chuyển tự động và không hoàn tác được: các khóa `abi:*`/`v4-hook-abi:*` bị xóa sau khi chuyển. Nội dung ABI không mất (nằm trong thư viện), chỉ bản nháp không parse được bị bỏ.
- Tên ABI do việc chuyển dữ liệu sinh ra có thể không đẹp (khi chưa biết tên contract); người dùng đổi tên được.

## Todo

- [x] Mô hình thư viện ABI có `id` và tên, alias contract → ABI
- [x] Chuyển dữ liệu cũ tự động
- [x] Thư viện selector, decode lồng, dấu vân tay theo mô hình mới
- [x] Form chọn/thêm ABI dùng chung (modal trang tx, tab Contracts, Hook ABI, trang ABIs)
- [x] Trang ABIs hai phần, tìm kiếm, đổi/bỏ alias, xóa kèm cảnh báo
- [x] Test, kiểm tra trên trình duyệt, README
