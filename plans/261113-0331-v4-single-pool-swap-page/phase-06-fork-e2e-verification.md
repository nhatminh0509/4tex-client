---
phase: 6
title: "Phase 6: Kiểm thử end-to-end trên fork"
status: todo
priority: P1
effort: "1d"
dependencies: [5]
---

# Phase 6: Kiểm thử end-to-end trên fork

## Tổng quan

Chứng minh toàn bộ luồng trên anvil fork của Base với một pool có hook do chính test deploy, dùng các module tra cứu, encode và giải mã của ứng dụng.

## Ghi chú triển khai (2026-11-13)

- Phần dựng môi trường chạy bằng TypeScript (`tests/fork/setup-fork.ts`) thay vì `Setup.s.sol`: Forge chỉ biên dịch `TestHook` và các helper của v4-core/solmate (`test-fork/src/Helpers.sol`). Mã runtime của hook được đặt tại `0x…c0c0` (bit cờ 0x00C0) bằng `anvil_setCode` thay vì đào địa chỉ bằng CREATE2, và thanh khoản được thêm qua `PoolModifyLiquidityTest` của v4-core. Không có `pools.json`; test lấy các key từ hàm dựng môi trường.
- Các test dùng một tài khoản mới tạo: tài khoản mặc định của anvil trên Base mainnet mang delegation EIP-7702 tới các contract sweeper, khiến khoản hoàn ETH của exact output biến mất trên fork.
- Việc quét log Initialize trong test bắt đầu từ block của fork (các pool được tạo sau block đó) để khỏi phát lại lịch sử Base qua RPC upstream.

## Yêu cầu

- [x] Dự án Foundry `test-fork/` (forge-std và v4-core dưới dạng git-submodule hoặc dependency `forge install`) gồm:
  - `TestHook.sol`: bật beforeSwap và afterSwap; beforeSwap revert với `error Blocked()` khi hookData bằng `0xdead`, còn lại thì phát một event mang hookData.
  - `Setup.s.sol`: đào một địa chỉ hook có đúng bit cờ (HookMiner qua CREATE2), deploy TestHook, deploy hai ERC20 test, khởi tạo trực tiếp hai pool trên PoolManager Base đã fork (ETH/TKA và TKA/TKB có hook), thêm thanh khoản qua một helper unlock-callback nhỏ (không dùng PositionManager), và cấp tiền cho tài khoản anvil mặc định. Ghi PoolKey và PoolId thu được vào `test-fork/out/pools.json`.
- [x] `scripts/fork.sh`: khởi động `anvil --fork-url $FORK_RPC_URL --chain-id 8453 --port 8546` (cổng cố định; dừng trước tiến trình nghe cổng do chính script này khởi động từ lần trước), chạy `Setup.s.sol`, rồi chạy vitest với `vitest.fork.config.ts`. Dừng anvil khi thoát bằng trap.
- [x] `tests/fork/swap.fork.test.ts` (viem test + wallet client với cổng 8546, khóa anvil mặc định) bao phủ:
  1. `poolKeyFromId` tra ra cả hai pool bằng nhánh dự phòng log Initialize và hash khớp.
  2. Exact input ETH → TKA với hookData `0x1234` thành công; event Swap được giải mã; số dư TKA của người dùng tăng ít nhất bằng amountOutMinimum.
  3. Exact output ETH → TKA thành công và ETH thừa được sweep lại (ETH người dùng đã tiêu ≤ amountInMaximum cộng gas, số dư ETH của router bằng 0 sau đó).
  4. Exact input TKA → TKB qua đủ chuỗi approve (ERC20 cho Permit2, Permit2 cho router).
  5. Exact output TKB → TKA.
  6. hookData `0xdead`: giả lập thất bại và `decodeRevert`, khi nhận ABI của TestHook từ `test-fork/out/` làm `extraAbis`, trả về `Blocked` với hook là target của WrappedError.
- [x] `npm run test:fork` chạy `scripts/fork.sh`. Cần `FORK_RPC_URL` (RPC Base bất kỳ); ghi chú trong `.env.example`.
- [x] Danh sách kiểm tra thủ công trong `README.md`: kết nối MetaMask với anvil fork (chain 8453, RPC `http://127.0.0.1:8546`) rồi chạy một swap trên giao diện; kết nối WalletConnect trên điện thoại với một testnet thật (cần `VITE_WC_PROJECT_ID`).

## File cần tạo

- `test-fork/foundry.toml`, `test-fork/src/TestHook.sol`, `test-fork/script/Setup.s.sol`
- `scripts/fork.sh`, `vitest.fork.config.ts`, `tests/fork/swap.fork.test.ts`
- `README.md` (cài đặt, biến môi trường, các script, kiểm tra thủ công)

## Các bước thực hiện

1. Khởi tạo dự án Foundry và các dependency; biên dịch TestHook và helper thanh khoản.
2. Viết Setup.s.sol và xác nhận đầu ra `pools.json` với một fork đang chạy.
3. Viết `fork.sh` có dọn tiến trình.
4. Viết sáu test fork, import trực tiếp các module `src/v4/*`.
5. Chạy `npm run test:fork` đến khi xanh; sau đó kiểm tra thủ công với MetaMask trên fork.

## Việc cần làm

- [x] TestHook và helper thanh khoản
- [x] Phần dựng môi trường (bằng TypeScript, xem ghi chú triển khai)
- [x] fork.sh với cổng cố định và dọn bằng trap
- [x] Sáu test fork
- [x] README có kiểm tra thủ công
- [ ] Swap thủ công bằng MetaMask trên fork; kiểm tra WalletConnect khi đã có projectId

## Tiêu chí thành công

- `npm run test:fork` qua cả sáu trường hợp.
- `npm run typecheck`, `npm run build`, `npm test` vẫn qua.
- Không còn tiến trình anvil nào sau khi script thoát (`lsof -i :8546` rỗng).

## Rủi ro

- Fork Base cần một RPC có trạng thái lịch sử; RPC công khai miễn phí có thể bị giới hạn tốc độ. Script đọc `FORK_RPC_URL` để người dùng tự cấp.
- Universal Router bản gốc đã deploy trên Base phải nhận struct trước `minHopPriceX36`; test 2 là lần kiểm chứng thực tế đầu tiên của điều này và là điều kiện dừng đã nêu ở phase 4.
