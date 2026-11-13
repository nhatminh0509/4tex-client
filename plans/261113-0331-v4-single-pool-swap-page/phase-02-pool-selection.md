---
phase: 2
title: "Phase 2: Chọn pool"
status: todo
priority: P1
effort: "5h"
dependencies: [1]
---

# Phase 2: Chọn pool

## Tổng quan

Cho người dùng chọn pool bằng cách nhập năm trường của PoolKey hoặc dán PoolId, tra cứu và kiểm tra pool đó, và nhớ các pool gần đây theo từng chain.

## Yêu cầu

- [x] Ô nhập PoolKey: currency0, currency1, fee, tickSpacing, hooks. Kiểm tra currency0 < currency1 (theo thứ tự số), fee ≤ 1_000_000 hoặc đúng 0x800000 (phí động), tickSpacing 1..32767.
- [x] Ô nhập PoolId (bytes32). Thứ tự tra cứu:
  1. `PositionManager.poolKeys(slice(poolId, 0, 25))`. Kết quả có `tickSpacing == 0` nghĩa là "không tìm thấy".
  2. Dự phòng: `getLogs` trên PoolManager cho `Initialize` với `topics[1] = poolId`, từ `poolManagerDeployBlock` đến mới nhất, theo từng đoạn (bắt đầu 50_000 block, chia đôi khi RPC báo lỗi khoảng, hiện tiến độ).
- [x] Luôn tính lại `keccak256(abi.encode(PoolKey))` và yêu cầu bằng PoolId (với PoolKey nhập tay thì hiển thị PoolId đã tính).
- [x] Pool gần đây lưu trong `localStorage` theo chainId, tối đa 20, nhãn là ký hiệu token. Mọi lần truy cập đều bọc trong try/catch.
- [x] Metadata token: native (địa chỉ 0) dùng ký hiệu native của chain với 18 chữ số thập phân; ERC20 đọc `symbol` và `decimals` qua multicall.

## File cần tạo

- `src/v4/abi.ts` (ABI tối giản: PositionManager.poolKeys, event Initialize và Swap của PoolManager, ERC20 symbol/decimals/balanceOf/allowance/approve)
- `src/v4/pool-key.ts` (kiểu dữ liệu, kiểm tra hợp lệ, `poolIdOf`, `poolKeyFromId`)
- `src/lib/recent-pools.ts`
- `src/components/pool-picker.tsx`
- `src/v4/pool-key.test.ts`

## Các bước thực hiện

1. Định nghĩa kiểu `PoolKey` và layout `encodeAbiParameters` `(address,address,uint24,int24,address)` cho `poolIdOf`.
2. Viết `poolKeyFromId(client, chain, poolId)` với tra cứu hai bước và kiểm tra lại bằng hash; trả về phương pháp đã tìm thấy pool.
3. Dựng `PoolPicker` với hai tab (PoolId / PoolKey), nút "Load", các chip pool gần đây, và thông báo lỗi ngay tại chỗ cho "không tìm thấy pool" hoặc "hash không khớp".
4. Unit test: `poolIdOf` với một pool đã biết (lấy một cặp PoolId và PoolKey từ Base mainnet qua lệnh gọi PositionManager lúc triển khai rồi ghim vào test), các trường hợp biên của phần kiểm tra hợp lệ, và `slice` còn 25 byte.

## Việc cần làm

- [x] ABI tối giản
- [x] `poolIdOf`, kiểm tra hợp lệ, `poolKeyFromId` có dự phòng và quét log theo đoạn
- [x] Giao diện `PoolPicker` với cả hai chế độ nhập
- [x] Pool gần đây trong localStorage
- [x] Unit test

## Tiêu chí thành công

- Dán một PoolId Base đã biết của pool có vị thế qua PositionManager thì tra ra bằng phương pháp 1.
- Test fork ở phase 6 tra ra một pool mới (chưa mint qua PositionManager) bằng phương pháp 2.
- PoolKey sai hiện lỗi không khớp hoặc "chưa khởi tạo", không làm trang bị lỗi.

## Rủi ro

- RPC công khai giới hạn khoảng `eth_getLogs`; vòng lặp chia đôi xử lý được nhưng có thể chậm trên chain có nhiều block. Hiện khoảng đã quét để người dùng đặt `VITE_RPC_<id>` khi cần.
