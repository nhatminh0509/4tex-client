---
phase: 2
title: "Phase 2: Nhận diện pool và PoolRef"
status: todo
priority: P1
effort: "6h"
dependencies: [1]
---

# Phase 2: Nhận diện pool và PoolRef

## Tổng quan

Thay `SelectedPool` chỉ dành cho v4 bằng union `PoolRef` và nhận diện chuỗi được dán là gì: PoolId v4, pool v3 hay pair v2, đã đối chiếu với factory chính thức.

## Yêu cầu

- [x] `PoolRef = V4PoolRef | V3PoolRef | V2PoolRef` với các trường chung `version`, `chainId`, `id` (PoolId hex với v4, địa chỉ pool với v2/v3), `token0`, `token1` (TokenInfo), `feeLabel`, `source`; v4 giữ `key: PoolKey`; v3 thêm `fee` và `tickSpacing`; v2 có phí cố định 3000 pips.
- [x] Nhận diện:
  - Hex 66 ký tự → tra v4 như hiện có.
  - Hex 42 ký tự → `multicall` với `allowFailure: true` gồm `token0()`, `token1()`, `fee()`, `tickSpacing()`, `getReserves()`. `fee` và `tickSpacing` thành công → v3; `getReserves` thành công còn `fee` thất bại → v2; còn lại thì từ chối "This address is not a Uniswap v2 or v3 pool".
  - Kiểm tra factory: v3 `getPool(token0, token1, fee)`, v2 `getPair(token0, token1)` phải bằng địa chỉ được dán (không phân biệt hoa thường); nếu không thì từ chối "This pool was not created by the official Uniswap v3 (or v2) factory on <chain>".
  - Chain không có factory của version đó → từ chối "Uniswap v3 (or v2) is not deployed on <chain>".
- [x] Tab pool key vẫn chỉ dành cho v4 và được gắn nhãn "v4 pool key".
- [x] Pool gần đây lưu `{ version, id, label }` theo từng chain và vẫn đọc được các mục v4 cũ (`{ key }`) mà không bị lỗi.

## File cần tạo / sửa

- Tạo: `src/pools/pool-ref.ts` (kiểu dữ liệu, `detectPool(client, chain, input)`)
- Tạo: `src/v2/pair.ts`, `src/v3/pool.ts` (đoạn ABI + `readV2Pair`, `readV3Pool`)
- Tạo: `src/pools/pool-ref.test.ts` (phân loại đầu vào, thông báo lỗi)
- Sửa: `src/components/pool-picker.tsx`, `src/lib/recent-pools.ts`, `src/App.tsx`, mọi component import `SelectedPool`

## Các bước thực hiện

1. Định nghĩa `PoolRef` và chuyển đường đi v4 của `pool-picker.tsx` vào `detectPool`.
2. Thêm các hàm đọc v2/v3 và kiểm tra factory.
3. Cập nhật picker: một ô nhập "Pool ID or pool address" với placeholder hiện cả hai dạng; tab "v4 pool key" không đổi.
4. Chuyển đổi pool gần đây: các mục không có `version` được coi là v4.
5. Unit test: phân loại độ dài 66/42/khác; chọn đúng thông báo từ kết quả multicall giả lập.

## Việc cần làm

- [x] Union `PoolRef` và `detectPool`
- [x] Hàm đọc v2/v3 và kiểm tra factory
- [x] Cập nhật picker và pool gần đây
- [x] Unit test

## Tiêu chí thành công

- Trên Base (kiểm tra thủ công trong trình duyệt), pool v3 và pair v2 WETH/USDC được nhận diện đúng version và phí; địa chỉ ERC20 (USDC) bị từ chối là "not a pool".
- Tra PoolId v4 hiện có vẫn hoạt động (test fork v4 số 1 vẫn qua ở phase 6).
