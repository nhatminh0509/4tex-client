---
phase: 7
title: "Tên contract từ nguồn công khai, cache trong trình duyệt"
status: completed
priority: P3
effort: "0.5d"
dependencies: [4]
---

# Phase 7: Tên contract từ nguồn công khai, cache trong trình duyệt

## Goal

Hiển thị tên contract cạnh địa chỉ (ví dụ `WETH9`, `FiatTokenProxy → FiatTokenV2_2`), lấy từ các nguồn công khai và cache bền trong trình duyệt. Phạm vi do người dùng yêu cầu ngày 2026-11-16.

## Files to Create / Modify

- Modify: `src/explorer/abi-sources.ts`: `ScanAbi` có thêm `name` và `implementationName`; Sourcify gọi thêm `fields=compilation` (tên ở `compilation.name`, tên implementation ở `proxyResolution`), Blockscout đọc `name` và `implementations[].name`, Etherscan đọc `ContractName`. `cleanName` làm sạch chuỗi từ bên thứ ba (bỏ ký tự điều khiển, tối đa 80 ký tự; chỉ render dạng text).
- Create: `src/explorer/contract-names.ts` (cache `localStorage`, khóa `contract-name:<chainId>:<address>`, hạn dùng, dọn bớt, thông báo thay đổi, `nameLabel`), `src/explorer/contract-name-lookup.ts` (`lookupContractName`: cache → explorer → `name()` của token), `src/hooks/use-contract-name.ts`.
- Modify: `src/explorer/resolve-abi.ts`: `scanContract` (đổi tên từ `scan`, export) ghi tên vào cache khi explorer trả lời; `resolveAbi` trả `name`/`implementationName` và gắn nhãn proxy chưa verify theo implementation đọc từ storage slot; `isScanSettled`.
- Modify: `src/components/tx-view/value-view.tsx` (`NamedAddress`, `ContractNameOr`; tham số kiểu `address` hiện tên đã biết), `tx-view.tsx` (Overview, dòng Transaction Action, tab Contracts), `event-list.tsx`, `call-trace.tsx`, `abi-library.tsx`, `nested-context.tsx` (`useTxChainId`), `src/styles.css`.

## Quyết định thiết kế

- **Không thêm request cho ABI:** tên nằm trong cùng phản hồi dùng để lấy ABI, và dùng chung bộ nhớ đệm theo phiên của lần quét. Chỉ địa chỉ chưa từng được quét (ví dụ trang ABIs) mới gọi thêm, đúng một lần.
- **Danh sách tham số không gọi mạng:** `address` trong tham số chỉ hiện tên đã có trong cache, để một tx có hàng trăm địa chỉ không bắn hàng trăm request. Địa chỉ ở Overview, Logs, Trace, tab Contracts và trang ABIs thì được tra.
- **Thứ tự nguồn:** contract Uniswap có sẵn trong app → tên explorer (Sourcify, Blockscout, Etherscan) → `name()` của ERC-20 chưa verify.
- **Hạn dùng:** tìm thấy 30 ngày; "không có" 1 ngày (contract verify sau sẽ sớm có tên). Tối đa 1500 mục, vượt thì bỏ mục cũ nhất để không đầy bộ nhớ trình duyệt.
- **Lỗi tạm thời không bị nhớ thành "không có tên":** timeout, 429, 5xx của explorer không ghi vào cache.
- **Không thêm:** nút xóa cache tên (hết hạn tự làm việc đó), tên cho ví EOA, ENS.

## Verification

- `npm test` (132 test), `npm run typecheck`, `npm run build`, `npm run test:fork` (17 test) đều qua.
- Trên trình duyệt với swap v4 thật trên Base (`0xf1067d8a…c675402`): Overview, Logs và tab Contracts hiện `Uniswap: Universal Router`, `Uniswap v4: PoolManager`, `WETH9`, `DopplerHookInitializer`, `DERC20`; tên cũng hiện trong các tham số như `dst`, `sender`; cache nằm trong `localStorage`. Lưu ABI cho USDC trên Base ở trang ABIs thì hiện `FiatTokenProxy → FiatTokenV2_2`; tải lại trang thì tên vẫn hiện mà không có request nào tới Sourcify.

## Risks

- Tên từ explorer là dữ liệu của bên thứ ba: một contract có thể đặt tên gây hiểu lầm. Nhãn chỉ là gợi ý (tooltip ghi nguồn), không thay thế việc kiểm tra địa chỉ.
- Sourcify thêm `compilation` vào phản hồi nên phản hồi lớn hơn một chút.

## Todo

- [x] Đọc tên từ Sourcify, Blockscout, Etherscan
- [x] Cache `localStorage` có hạn dùng và giới hạn số mục
- [x] Dự phòng `name()` cho token chưa verify
- [x] Hiển thị tên ở Overview, Logs, Trace, Contracts, trang ABIs, tham số
- [x] Test, kiểm tra trên trình duyệt, README
