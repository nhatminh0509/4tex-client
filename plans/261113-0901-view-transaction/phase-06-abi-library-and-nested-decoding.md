---
phase: 6
title: "Thư viện ABI và decode lồng nhau theo selector"
status: completed
priority: P2
effort: "0.5d"
dependencies: [4]
---

# Phase 6: Thư viện ABI và decode lồng nhau theo selector

## Goal

> **Đã thay đổi ở phase 9:** cách lưu ABI theo từng contract và ABI "không gắn contract" mô tả dưới đây được thay bằng thư viện ABI có tên và alias contract → ABI. Phần decode theo selector và decode lồng nhau giữ nguyên.

Quản lý ABI theo contract ở một trang riêng, lưu cục bộ trong trình duyệt, và decode theo selector: một ABI đã lưu decode được cả các contract khác cùng interface, và các tham số `bytes` là calldata của lời gọi khác (như `makeCalls`, multicall) được decode lồng nhau nhiều tầng. Phạm vi do người dùng yêu cầu ngày 2026-11-16, sau khi phase 1–5 hoàn thành.

## Files to Create / Modify

- Modify: `src/lib/abi-store.ts`: `listStoredAbis()` (kể cả khóa cũ `v4-hook-abi:*`), bộ đếm thay đổi (`useAbiStoreVersion`, cũng bắt sự kiện `storage` từ tab khác), `abiToStoredText` (chỉ lưu mảng ABI, bỏ bytecode của artifact), `prettyAbiText`.
- Create: `src/explorer/abi-library.ts` (`libraryAbi(chainId)`: gộp mọi ABI đã lưu của chain, cache theo bộ đếm), `src/explorer/nested.ts` (`siblingHints`, `decodeNestedCall`), `src/explorer/abi-summary.ts` (liệt kê hàm/event/error kèm selector, tìm kiếm).
- Modify: `src/explorer/decode.ts`: chỉ mục selector theo từng ABI (`selectorIndex`), tùy chọn `exact` cho `decodeCall`, nguồn mới `library` trong `decodeKnown` (thứ tự: ABI của chính địa chỉ → ABI chung → thư viện), `DecodeDeps.library`. `src/explorer/trace.ts` dùng cùng thư viện cho frame của trace. `src/explorer/abi-sources.ts` thêm `library` vào `AbiSource`.
- Create: `src/components/abi-library.tsx` (trang `#/abis`), `src/components/tx-view/nested-context.tsx` (`NestedDecodeProvider`, `useNestedCall`).
- Modify: `src/components/tx-view/value-view.tsx` (`BytesValue` decode lồng nhau, `hint` cho `bytes`/`bytes[]`, nhãn "Your ABIs"), `tx-view.tsx` (Input Data dùng `Value` trực tiếp để giữ tham số `address` bên cạnh), `abi-input.tsx` (bỏ `onSaved`, `force`), `src/hooks/use-tx-details.ts` (khóa query theo bộ đếm toàn cục), `src/lib/hash-route.ts` và `src/App.tsx` (tab ABIs).

## Quyết định thiết kế

- **Địa chỉ đích của `bytes`:** lấy từ tham số cùng cấp: `address` đứng cạnh `bytes`, hoặc `address[]` đứng cạnh `bytes[]` (theo vị trí). Ưu tiên tham số có tên kiểu `target/to/callee…`, hoặc tham số duy nhất cùng loại; nếu mơ hồ thì không đoán. Struct như `Call3 {target, allowFailure, callData}` được xử lý vì mỗi tuple tự tính lại các tham số cùng cấp.
- **Hai mức chặt:** có ABI của contract đích thì chấp nhận decode khớp (selector + giải mã được); không có đích thì chỉ chấp nhận khi encode lại ra đúng từng byte, để bytes thường không bị nhận nhầm là lời gọi.
- **ABI của contract đích chưa có:** lấy từ Sourcify/Blockscout/Etherscan (dùng lại `resolveAbi` và cache của nó); nếu vẫn không có thì hiện "+ Add ABI" ngay cạnh giá trị bytes.
- **Thay thế vẫn là quy tắc:** ABI lưu cho một địa chỉ vẫn thay thế ABI explorer của địa chỉ đó (quyết định đã chốt trước). Thư viện chỉ bổ sung việc tra theo selector cho những gì chưa decode được.
- **ABI không gắn contract (yêu cầu bổ sung ngày 2026-11-16):** form có lựa chọn "Not tied to a contract". ABI đó không có địa chỉ, được lưu theo tên (khóa `abi-lib:<tên>`, so sánh không phân biệt hoa thường và khoảng trắng đầu cuối, lưu lại cùng tên là thay thế) và áp dụng cho mọi mạng vì selector không phụ thuộc mạng. `libraryAbi` gộp ABI của chain với các ABI này (ABI gắn contract đứng trước). Nó chỉ dùng để decode theo selector, không thay thế ABI explorer của địa chỉ nào. Đổi tên một mục khi sửa sẽ xóa khóa cũ.
- **Chữ ký online cho calldata lồng nhau (bổ sung ngày 2026-11-16, sau khi người dùng gặp `makeCalls(address[] targets_, uint256[] msgValues_, bytes[] callDatas_)` có `callDatas_` không decode được):** nguyên nhân là ABI của đích không có selector `0xfda8aed4` (openchain biết là `swap((address,uint256,address,uint256),(address,uint256,bytes))`) và trang im lặng. Giờ thứ tự là: ABI đã biết → ABI của đích lấy từ explorer → cơ sở dữ liệu chữ ký (nhãn Guessed, chỉ nhận chữ ký encode lại ra đúng từng byte, để `mintPro(uint256)` không "decode" nhầm calldata dài). Chỉ calldata có dạng selector + các word 32 byte mới gọi mạng. Nếu vẫn không decode được thì hiện lý do cùng nút "+ Add ABI". Tên tham số có dấu gạch dưới (`targets_`) cũng được nhận là đích.
- **Không thêm:** export/import, nhãn tên cho ABI.

## Tasks & Steps

1. Store: liệt kê, bộ đếm thay đổi, lưu gọn. Test: khóa mới thắng khóa cũ, mục hỏng được báo lỗi, subscriber được gọi.
2. Decode: chỉ mục selector, `exact`, nguồn `library`. Test: địa chỉ không có ABI vẫn decode được bằng ABI lưu cho địa chỉ khác; ABI của chính địa chỉ và ABI chung đứng trước thư viện.
3. Decode lồng nhau: `siblingHints`, `decodeNestedCall`, hook `useNestedCall`. Test: `makeCalls` chứa `multicall` chứa `deposit`, mỗi tầng dùng ABI đúng; bytes giống selector nhưng sai dạng bị bỏ qua.
4. Trang `#/abis`: thêm/thay/sửa/xoá (xoá hai bước), danh sách selector, tìm theo địa chỉ, tên hoặc selector, lọc theo mạng.
5. Kiểm tra trên trình duyệt với tx Multicall3 `aggregate3` thật trên Base, và chạy lại fork test.

## Verification

- `npm test` (114 test), `npm run typecheck`, `npm run build`, `npm run test:fork` (17 test) đều qua.
- Trên trình duyệt với tx `0x31c7a3be…f45e` trên Base: `aggregate3` được decode bằng ABI Sourcify; hai `callData` của hai pool chưa có ABI hiện "No ABI for the target" cùng nút "+ Add ABI"; thêm ABI `swap` cho pool đầu thì cả hai `callData` đều được decode (pool thứ hai nhờ cùng selector); xoá ABI thì quay lại trạng thái không có ABI; thêm ABI ở trang `#/abis` rồi quay lại tx đã cache thì decode lồng nhau hiện ngay. Trang `#/abis` kiểm tra thêm: tìm theo selector, bảng selector, thay ABI, xoá có xác nhận, dán nguyên artifact (bytecode bị bỏ), giao diện 375px không cuộn ngang.

- Kiểm tra thêm trên trình duyệt cho ABI không gắn contract: lưu một ABI `swap` chỉ có tên "Pair swap" thì cả hai `callData` trong tx Multicall3 trên Base được decode (nhãn "Your ABIs") mà không cần ABI gắn với pool nào; đổi tên không để lại mục cũ; tìm theo tên và theo selector; xoá có xác nhận.

## Risks

- Một selector trùng hợp có thể khớp một hàm không liên quan khi không có đích. Chế độ `exact` giảm rủi ro này nhưng không loại bỏ hoàn toàn với calldata rất ngắn (ví dụ hàm không tham số); nhãn nguồn luôn cho biết ABI nào đã decode.
- Thư viện chỉ có ở trình duyệt hiện tại: xoá dữ liệu trang là mất. Chưa có export/import.

## Todo

- [x] Store: liệt kê, thông báo thay đổi, lưu gọn
- [x] Chỉ mục selector, `exact`, nguồn `library`
- [x] Decode lồng nhau cho `bytes` và `bytes[]` với đích lấy từ tham số cùng cấp
- [x] Trang quản lý ABI `#/abis`
- [x] Test, kiểm tra trên trình duyệt, README
