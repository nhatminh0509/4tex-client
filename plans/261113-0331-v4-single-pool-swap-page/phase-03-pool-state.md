---
phase: 3
title: "Phase 3: Trạng thái pool"
status: todo
priority: P1
effort: "3h"
dependencies: [2]
---

# Phase 3: Trạng thái pool

## Tổng quan

Hiển thị trạng thái trực tiếp của pool đã chọn từ StateView cùng quyền của hook, và làm mới sau mỗi lần swap.

## Yêu cầu

- [x] Đọc `StateView.getSlot0(poolId)` → sqrtPriceX96, tick, protocolFee, lpFee; và `StateView.getLiquidity(poolId)`.
- [x] Nếu `sqrtPriceX96 == 0` thì đánh dấu pool "chưa khởi tạo" và vô hiệu hóa form swap.
- [x] Hiện giá dễ đọc của currency1 theo currency0 đã điều chỉnh theo số thập phân, kèm các giá trị thô.
- [x] Phí LP: khi `PoolKey.fee == 0x800000` thì gắn nhãn "dynamic" và hiện `lpFee` hiện tại từ slot0; ngược lại hiện phí tĩnh. Hiện cả protocolFee.
- [x] Quyền của hook giải mã từ 14 bit thấp của địa chỉ hook (tên lấy từ `Hooks.sol`); địa chỉ 0 hiện "no hook".
- [x] Cung cấp hàm `refetch` để phase swap gọi sau khi có receipt.

## File cần tạo

- `src/v4/state-view.ts` (đoạn ABI + hàm đọc)
- `src/v4/hook-flags.ts` và `src/v4/hook-flags.test.ts`
- `src/components/pool-state.tsx`

## Các bước thực hiện

1. Thêm các đoạn ABI của StateView cho `getSlot0` và `getLiquidity`.
2. Viết `hookPermissions(address)` trả về tên các cờ đang bật, từ bit 13 BEFORE_INITIALIZE đến bit 0 AFTER_REMOVE_LIQUIDITY_RETURNS_DELTA.
3. Dựng `PoolState` với bốn ô số liệu và danh sách quyền, dùng `useReadContracts` theo chainId và poolId.
4. Unit test `hookPermissions` trên các địa chỉ dựng tay (ví dụ `0x…00C0` cho BEFORE_SWAP và AFTER_SWAP).

## Việc cần làm

- [x] Đọc StateView
- [x] Bộ giải mã quyền hook và test
- [x] Component `PoolState` có refetch

## Tiêu chí thành công

- Với một pool Base đã biết, tick và liquidity khớp với giá trị hiện trên explorer khi đọc StateView ở cùng block.
- Sau một lần swap trên fork ở phase 6, tick hiển thị thay đổi và khớp với tick trong event Swap.
