---
phase: 1
title: "Kiểm chứng cơ chế nối chặng trên fork"
status: completed
priority: P1
effort: "4h"
dependencies: []
---

# Phase 1: Kiểm chứng cơ chế nối chặng trên fork

## Mục tiêu

Chứng minh trên fork Base rằng Universal Router đã deploy chấp nhận mọi cơ chế mà route cần, trước khi viết module route.

## Bối cảnh

- Repo chỉ dùng `SETTLE_ALL` (0x0c), `TAKE_ALL` (0x0f), `SWAP_EXACT_IN_SINGLE` (0x06), `SWAP_EXACT_OUT_SINGLE` (0x08) ở [src/v4/router.ts](../../src/v4/router.ts). Layout cố định theo router bản gốc (trước `minHopPriceX36`).
- `SETTLE = 0x0b` với tham số `(currency, amount, payerIsUser)` và `TAKE = 0x0e` với tham số `(currency, recipient, amount)` đã có trong bảng giải mã của [src/router/decode-commands.ts](../../src/router/decode-commands.ts) (dòng 19–20 và 75–78). Đây là bằng chứng gián tiếp; vẫn cần fork test xác nhận router đã deploy chấp nhận chúng.
- `v4-periphery` không được vendor trong `test-fork/lib`, nên `OPEN_DELTA = 0` và `CONTRACT_BALANCE = 1 << 255` (dùng chung cho router và `ActionConstants`) **chưa được kiểm chứng** trong repo.
- Lệnh v2/v3 với `payerIsUser = false` và `amount = CONTRACT_BALANCE` trả tiền từ số dư router. `WRAP_ETH` với `CONTRACT_BALANCE` wrap toàn bộ ETH của router.

## Việc cần làm

1. Đối chiếu các hằng số trên với source `v4-periphery` và `universal-router` ở đúng commit mà layout hiện tại dựa vào (`IV4Router.sol` commit 2827167, `Dispatcher.sol` commit 5aefc7e). Ghi link và kết quả vào phần Bằng chứng bên dưới.
2. Viết fork test spike `tests/fork/route-mechanics.fork.test.ts`, encode tay (chưa có `route.ts`), mỗi test một cơ chế:
   - v3 exactIn về `ADDRESS_THIS`, rồi v2 exactIn với `CONTRACT_BALANCE`, `payerIsUser = false`.
   - Một chặng v2/v3 về `ADDRESS_THIS`, rồi `V4_SWAP` với `[SETTLE(CONTRACT_BALANCE, false), SWAP_EXACT_IN_SINGLE(amountIn = OPEN_DELTA), TAKE(MSG_SENDER, OPEN_DELTA)]`.
   - `V4_SWAP` exactOut trả từ router: `[SWAP_EXACT_OUT_SINGLE, SETTLE(OPEN_DELTA, false), TAKE(ADDRESS_THIS, OPEN_DELTA)]`.
   - Nối v4 ETH sang WETH bằng `WRAP_ETH(ADDRESS_THIS, CONTRACT_BALANCE)`, và chiều ngược lại bằng `UNWRAP_WETH(ADDRESS_THIS, 0)`.
   - `SWEEP` một ERC-20 dư về ví.
3. Mỗi test kiểm tra giao dịch thành công và số dư router bằng 0 sau đó.

## File tạo / sửa

- Tạo: `tests/fork/route-mechanics.fork.test.ts` (có thể xoá hoặc gộp vào `multihop.fork.test.ts` ở phase 5)
- Sửa (nếu cần pool phù hợp): `tests/fork/setup-fork.ts`

## Kiểm chứng

- `npm run test:fork -- route-mechanics` pass.

## Điểm dừng

Nếu một cơ chế revert và không giải thích được bằng source, dừng lại và hỏi người dùng. Không đổi sang action multi-hop của v4 hay layout router khác khi chưa hỏi.

## Bằng chứng

- Không viết spike riêng: các encoder cấp thấp (`v4HopStep`, `sweepToken`, `CONTRACT_BALANCE`, `OPEN_DELTA`) được viết trước, rồi kiểm chứng thẳng bằng `tests/fork/multihop.fork.test.ts`, nên không có file `route-mechanics.fork.test.ts`.
- `npm run test:fork -- multihop` (2026-11-19): 7/7 pass ngay lần đầu, gồm các cơ chế: v2/v3 trả từ số dư router bằng `CONTRACT_BALANCE`, v4 `SETTLE`(`CONTRACT_BALANCE` hoặc `OPEN_DELTA`) + swap `OPEN_DELTA` + `TAKE`(`OPEN_DELTA`), `UNWRAP_WETH(ADDRESS_THIS, 0)` và `WRAP_ETH(ADDRESS_THIS, CONTRACT_BALANCE)` giữa các chặng, `SWEEP` ERC-20. Mọi test đều kiểm tra router còn 0 ETH/WETH/USDC/TKA.
- `scripts/fork.sh` giờ chuyển tham số cho vitest, để chạy được một file.
