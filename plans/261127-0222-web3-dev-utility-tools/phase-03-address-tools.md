---
phase: 3
title: "Phase 3: Tool địa chỉ: CREATE/CREATE2, Storage slot, Merkle"
status: completed
priority: P2
effort: "1d"
dependencies: [1]
---

# Phase 3: Tool địa chỉ: CREATE/CREATE2, Storage slot, Merkle

## Overview

Thêm 3 tool thuộc nhóm `address`. Trong số đó chỉ Storage slot đọc RPC, và chỉ khi người dùng bấm đọc.

## Files

| Tool | View | Lib (có `.test.ts`) | Page |
|---|---|---|---|
| CREATE/CREATE2 | `create-address` | `src/lib/create-address.ts` | `src/components/create-address-page.tsx` |
| Storage slot | `storage-slot` | `src/lib/storage-slot.ts` | `src/components/storage-slot-page.tsx` |
| Merkle tree | `merkle` | `src/lib/merkle-tree.ts` | `src/components/merkle-page.tsx` |

Mỗi tool cũng sửa `src/tools.ts`, `src/lib/hash-route.ts`, `src/App.tsx` và `src/lib/i18n-vi.ts`.

## Requirements

- **CREATE/CREATE2**:
  - Tab CREATE: deployer và nonce, tính bằng `getContractAddress({ opcode: 'CREATE' })`.
  - Tab CREATE2: deployer, salt (hex 32 byte, hoặc text sẽ được hash bằng keccak256), và init code hoặc init code hash, tính bằng `getContractAddress({ opcode: 'CREATE2' })`.

  Có preset deployer cho CREATE2 Deployer Proxy `0x4e59b44847b379578588920cA78FbF26c0B4956C`. Kết quả hiện dạng checksum, kèm link sang Explorer.
- **Storage slot**: có 4 chế độ.
  - Mapping: base slot và một chuỗi key kèm type, dùng cho mapping lồng nhau. Công thức là `keccak256(abi.encode(key, slot))`.
  - Mảng động: `keccak256(slot) + index * size`.
  - ERC-1967: các slot cố định cho implementation, admin và beacon.
  - EIP-7201: `keccak256(abi.encode(uint256(keccak256(id)) - 1)) & ~0xff`.

  Nút "Đọc" gọi `getStorageAt` trên chain đang chọn, qua `usePublicClient`, với một địa chỉ contract. Giá trị hiện dạng hex, uint và address khi hợp lệ. Có thể dùng lại logic đọc ERC-1967 trong `src/explorer/proxy.ts` nếu nó đã có hằng số.
- **Merkle tree**: input là danh sách lá, mỗi lá một dòng, giá trị cách nhau bằng dấu phẩy, kèm encoding của lá (ví dụ `address,uint256`). Tính root theo đúng `StandardMerkleTree` của OpenZeppelin: lá là `keccak256(bytes.concat(keccak256(abi.encode(values))))`, sort lá, sort từng cặp khi hash. Bấm vào một lá để lấy proof. Có tab kiểm tra: root, lá và proof cho ra true hoặc false. Copy được root, proof dạng JSON và toàn bộ cây dạng JSON tương thích `StandardMerkleTree.dump()`.

## Test vectors

- CREATE: deployer `0x6ac7ea33f8831ea9dcc53393aaa88b25a785dbf0`, nonce 0, cho ra `0xcd234a471b72ba2f1ccf0a70fcaba648a5eecd8d`.
- CREATE2: các ví dụ trong EIP-1014 (ví dụ 0: address 0, salt 0, init code `0x00` cho ra `0x4D1A2e2bB4F88F0250f26Ffff098B0b30B26BF38`).
- ERC-1967 implementation slot bằng `0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc`. EIP-7201 với `example.main` cho ra `0x183a6125c38840424c4a85fa12bab2ab606c4b6d0e7cc73c0c06ba5300eab500` (giá trị trong spec).
- Merkle: một cây 3 lá `address,uint256` có root được tính sẵn bằng `@openzeppelin/merkle-tree` (chạy một lần ngoài repo, rồi ghi root và proof vào test làm hằng số), và mọi proof phải verify ra true.

## Todo

- [x] CREATE/CREATE2: lib, test, page, route
- [x] Storage slot: lib, test, page có đọc RPC, route
- [x] Merkle tree: lib, test, page, route
- [x] Đăng ký 3 tool với `group: 'address'` cùng nhãn tiếng Việt

## Success Criteria

`npm test -- create-address storage-slot merkle-tree` chạy qua. Trên dev server: đọc slot ERC-1967 của một proxy USDC mainnet ra đúng địa chỉ implementation.

## Risks

- Merkle tree chỉ cần lệch một bước sort là root sai. Vì vậy test phải dùng hằng số lấy từ OpenZeppelin, không được dùng giá trị tự tính.
