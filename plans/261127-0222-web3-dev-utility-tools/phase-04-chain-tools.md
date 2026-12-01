---
phase: 4
title: "Phase 4: Tool đọc chain: ENS, Gas tracker"
status: completed
priority: P2
effort: "4h"
dependencies: [1]
---

# Phase 4: Tool đọc chain: ENS, Gas tracker

## Overview

Thêm 2 tool có đọc RPC: ENS thuộc nhóm `address`, Gas tracker thuộc nhóm `utils`.

## Files

| Tool | View | Lib (có `.test.ts`) | Page |
|---|---|---|---|
| ENS | `ens` | `src/lib/ens.ts` | `src/components/ens-page.tsx` |
| Gas tracker | `gas` | `src/lib/gas-fees.ts` | `src/components/gas-page.tsx` |

Mỗi tool cũng sửa `src/tools.ts`, `src/lib/hash-route.ts`, `src/App.tsx` và `src/lib/i18n-vi.ts`.

## Requirements

- **ENS**:
  - Một ô nhập duy nhất. Nếu là tên thì chuẩn hóa bằng `normalize` từ `viem/ens`, rồi gọi `getEnsAddress`, `getEnsAvatar` và `getEnsText` cho các khóa `url`, `com.twitter`, `com.github`, `email`, `description`.
  - Nếu là địa chỉ thì gọi `getEnsName` để tra ngược.
  - Luôn dùng `usePublicClient({ chainId: 1 })` và ghi rõ trên trang rằng dữ liệu lấy từ Ethereum mainnet.
  - Khi RPC không trả lời hoặc timeout (kiểm bằng `isUnreachable` trong `rpc-transport.ts`), báo lỗi kèm link tới `#/rpc`. Tên không có bản ghi thì báo "Chưa đăng ký hoặc chưa đặt địa chỉ".

  URL: `#/ens?q=…`. Lib chỉ chứa phần thuần (nhận diện input là tên hay địa chỉ, chuẩn hóa, danh sách khóa text) để test được.
- **Gas tracker**:
  - Dùng `getFeeHistory({ blockCount: 20, rewardPercentiles: [10, 50, 90] })` trên chain đang chọn, tự làm mới mỗi 12 giây qua react-query với `refetchInterval`.
  - Hiện base fee mới nhất và base fee ước tính cho block kế tiếp, priority fee ba mức chậm/vừa/nhanh, và biểu đồ cột nhỏ base fee của 20 block.
  - Có ô gas limit (mặc định 21000, preset cho ERC-20 transfer và swap) để ước tính phí mỗi mức theo native token.
  - Chain không hỗ trợ EIP-1559 thì quay về `getGasPrice`.

  Lib `gas-fees.ts` gồm hàm thuần: tính percentile từ fee history, đổi sang gwei, và tính chi phí.

## Test vectors

- ENS: `vitalik.eth` được nhận là tên, `0xd8dA…6045` được nhận là địa chỉ. `normalize('VitaLik.eth')` cho ra `vitalik.eth`.
- Gas: một fee history giả lập (dữ liệu cố định trong test, chỉ dùng cho hàm thuần) cho ra đúng mức chậm/vừa/nhanh. Chi phí bằng `gasLimit * (baseFee + tip)`.

## Todo

- [x] ENS: lib, test, page, route, trạng thái lỗi RPC
- [x] Gas tracker: lib, test, page, route, tự làm mới
- [x] Đăng ký: ENS vào `group: 'address'`, Gas vào `group: 'utils'`, cùng nhãn tiếng Việt

## Success Criteria

`npm test -- ens gas-fees` chạy qua. Trên dev server: `vitalik.eth` ra địa chỉ `0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045`, tra ngược ra lại `vitalik.eth`, và Gas tracker trên mainnet hiện số liệu và tự làm mới.
