---
phase: 2
title: "Phase 2: Tool encode: Hash, ABI, Hex/bytes, Raw tx"
status: completed
priority: P2
effort: "1d"
dependencies: [1]
---

# Phase 2: Tool encode: Hash, ABI, Hex/bytes, Raw tx

## Overview

Thêm 4 tool chạy offline, tất cả thuộc nhóm `encode`. Các tool này chỉ gọi hàm thuần của `viem`, không cần RPC.

## Files

| Tool | View | Lib (có `.test.ts`) | Page |
|---|---|---|---|
| Hash & selector | `hash` | `src/lib/hash-tool.ts` | `src/components/hash-page.tsx` |
| ABI encoder | `abi-encode` | `src/lib/abi-encode.ts` | `src/components/abi-encode-page.tsx` |
| Hex/bytes | `hex` | `src/lib/hex-bytes.ts` | `src/components/hex-page.tsx` |
| Raw tx decoder | `raw-tx` | `src/lib/raw-tx.ts` | `src/components/raw-tx-page.tsx` |

Mỗi tool cũng sửa `src/tools.ts`, `src/lib/hash-route.ts` (thêm vào `Route`, parse và href), `src/App.tsx` và `src/lib/i18n-vi.ts`.

## Requirements

- **Hash**: input là text UTF-8 hoặc hex, có nút chọn cách đọc input. Output gồm `keccak256`, `sha256` và `ripemd160`. Khi input trông như một signature (`name(types)` hoặc `event Name(...)`), hiện thêm selector 4 byte (`toFunctionSelector`) và topic0 (`toEventSelector`). URL: `#/hash?input=…&as=hex`.
- **ABI encoder**: có hai tab.
  - Encode: nhận danh sách types (`uint256, address[]` hoặc `(uint256,bool)`), parse bằng `parseAbiParameters`, mỗi type một ô giá trị, parse giá trị bằng `parseArgs` trong `src/explorer/abi-args.ts`. Output là `encodeAbiParameters` và `encodePacked` (encodePacked báo lỗi riêng khi có tuple).
  - Decode: types kèm hex, dùng `decodeAbiParameters`.

  URL: `#/abi-encode?tab=decode&types=…&data=…`.
- **Hex/bytes**: nhập ở một ô và đổi qua lại giữa hex, decimal (bigint), string UTF-8, bytes32 (`stringToHex(s, { size: 32 })`), và mảng byte. Có pad trái/phải tới N byte, slice theo offset và độ dài, và hiện độ dài bằng byte. Không làm lại phần đổi đơn vị wei/ether vì Calculator và Convert đã có.
- **Raw tx**: dùng `parseTransaction` cho mọi loại tx (legacy, 2930, 1559, 4844, 7702), `recoverTransactionAddress` để tìm người gửi, và `keccak256(raw)` để ra tx hash. Hiện các trường, decode `data` bằng logic decode sẵn có trong `src/explorer/decode.ts`, và có link sang Explorer với tx hash cùng `chainId` trong tx. Nếu tx chưa ký thì vẫn hiện các trường, nhưng ghi rõ "không có chữ ký".

## Test vectors

- `transfer(address,uint256)` cho ra `0xa9059cbb`. `Transfer(address,address,uint256)` cho ra `0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef`.
- `keccak256("")` bằng `0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470`.
- Encode `(uint256 1, address 0x…01)` rồi decode lại phải ra đúng giá trị ban đầu. encodePacked với tuple phải báo lỗi.
- Hex: `"abc"` ↔ `0x616263`. Đổi bytes32 qua lại vẫn giữ nguyên chuỗi.
- Raw tx: lấy một raw tx 1559 đã ký sẵn trong test (ký bằng private key Anvil số 0 qua `privateKeyToAccount` ngay trong test) và kiểm tra người gửi tìm lại được đúng địa chỉ.

## Todo

- [x] Hash: lib, test, page, route
- [x] ABI encoder: lib, test, page, route
- [x] Hex/bytes: lib, test, page, route
- [x] Raw tx: lib, test, page, route
- [x] Đăng ký 4 tool với `group: 'encode'` cùng nhãn tiếng Việt

## Success Criteria

`npm test -- hash-tool abi-encode hex-bytes raw-tx` chạy qua. Mỗi trang hiện đúng output cho test vector, và tải lại trang vẫn giữ input.

## Security

Private key chỉ dùng trong file test và là key công khai của Anvil. Giao diện không có ô nhập key.
