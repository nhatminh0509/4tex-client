---
title: "Swap Uniswap v2 và v3 vào đúng một pool"
description: "Mở rộng trang swap v4 để địa chỉ pool v2 hoặc v3 được dán vào sẽ được nhận diện, đối chiếu với factory chính thức của Uniswap và swap qua Universal Router bản gốc."
status: completed
priority: P1
effort: 4d
tags: [feature, frontend, web3, uniswap-v2, uniswap-v3]
blockedBy: [261113-0331-v4-single-pool-swap-page]
blocks: []
created: 2026-11-13
---

# Swap Uniswap v2 và v3 vào đúng một pool

## Tổng quan

Mở rộng trang swap v4 để địa chỉ pool v2 hoặc v3 được dán vào sẽ được nhận diện, đối chiếu với factory chính thức của Uniswap và swap qua Universal Router bản gốc. Một ô nhập duy nhất nhận PoolId v4 dài 32 byte hoặc địa chỉ pool v2/v3 dài 20 byte. Approve (Permit2), giả lập trước khi gửi, thẻ swap và khung kết quả dùng chung. Phạm vi đã được xác nhận trong buổi `ak-advise` ngày 2026-11-13.

## Mục tiêu

| # | Mục tiêu | Ưu tiên |
|---|----------|---------|
| 1 | Swap vào đúng một pool v2 hoặc v3 chính thức, cùng luồng với v4 | P1 |
| 2 | Trả hoặc nhận ETH native (router tự wrap/unwrap) hoặc dùng WETH trực tiếp trên pool chứa token wrapped native | P1 |
| 3 | Giữ nguyên hành vi của v4 và các test fork của nó | P1 |

## Các phase

| # | Phase | Status |
|---|-------|--------|
| 1 | [Kiểm chứng layout router và bảng chain](./phase-01-start.md) | Pending |
| 2 | [Nhận diện pool và PoolRef](./phase-02-pool-detection-and-poolref.md) | Pending |
| 3 | [Trạng thái và báo giá](./phase-03-state-and-quotes.md) | Pending |
| 4 | [Encode swap và wrap native](./phase-04-swap-encoding-and-native-wrap.md) | Pending |
| 5 | [Kết quả, lỗi và giao diện](./phase-05-results-errors-and-ui.md) | Pending |
| 6 | [Test fork, tài liệu và review](./phase-06-fork-tests-docs-and-review.md) | Pending |

Các phase chạy theo thứ tự. Phase 1 là điểm chặn: nếu router đã deploy từ chối layout 5 trường thì dừng lại và hỏi.

## Các quyết định (đã xác nhận với người dùng)

- Mục đích: test các pool v2/v3 của chính team, giống v4.
- Cách chọn pool: chỉ dán và tự nhận diện (32 byte = PoolId v4, 20 byte = địa chỉ pool v2/v3). Không tra pool v2/v3 theo cặp token.
- Chỉ nhận pool từ các factory chính thức của Uniswap v2/v3; mọi thứ khác bị từ chối.
- Pool chứa token wrapped native: người dùng chọn native (router wrap/unwrap) hoặc dùng token wrapped trực tiếp.
- Dùng cùng Universal Router bản gốc như v4; không dùng V2Router02/SwapRouter.
- Không có lớp plugin/registry: dùng union phân biệt `PoolRef` và các module theo từng version (`src/v2`, `src/v3`, `src/v4` có sẵn).

## Sự thật đã xác minh (nguồn đọc ngày 2026-11-13)

- `Dispatcher.sol` của Universal Router ở commit 5aefc7e (tháng 11/2024, thế hệ của router bản gốc): `V3_SWAP_EXACT_IN/OUT` (0x00/0x01) và `V2_SWAP_EXACT_IN/OUT` (0x08/0x09) nhận 5 trường `(address recipient, uint256 amount, uint256 limit, path, bool payerIsUser)`. Path của v3 là `bytes` đóng gói; path của v2 được giải mã bằng `toAddressArray(3)`, nên được ABI-encode dưới dạng `address[]`. Nhánh `main` về sau đã thêm trường thứ 6 kiểu `uint256[]`; không dùng nó.
- `WRAP_ETH` (0x0b) nhận `(address recipient, uint256 amount)`; `UNWRAP_WETH` (0x0c) nhận `(address recipient, uint256 amountMin)`; `SWEEP` (0x04) nhận `(address token, address recipient, uint160 amountMin)`.
- Deployment v2 (`content/protocols/v2/deployments.mdx`): Mainnet, Sepolia, Unichain, Arbitrum, Avalanche, BNB, Base, Optimism, Polygon, Zora, World Chain, Monad, X Layer, MegaETH, Tempo, Robinhood Chain.
- Deployment v3 (`content/protocols/v3/deployments/*`): Arbitrum, Avalanche, Base, BNB, Celo, Ethereum, MegaETH, Monad, Optimism, Polygon, Robinhood Chain, Tempo, Unichain, World Chain, X Layer, Zora (cùng các testnet được liệt kê trong các trang đó). Mỗi trang liệt kê UniswapV3Factory và QuoterV2.
- Ink và Soneium không có v2 lẫn v3 trong tài liệu.

## Phân tích khả năng mở rộng

Ranh giới dùng chung là "một pool đã chọn mà thẻ swap có thể báo giá và swap". Hợp đồng giữ ổn định: `PoolRef` (version, chainId, định danh pool, thông tin token0/token1, nhãn phí) cùng bốn hàm theo từng version (detect, readState, quote, encodeSwap). Việc thêm v2/v3 chỉ đổi phần nhận diện, trạng thái, báo giá và encode; approve, giả lập, khung vỏ của panel kết quả và mã ví giữ nguyên. Phase 6 chứng minh điều này bằng cách chạy các test fork v4 không đổi cạnh các test v2/v3 mới.

## Ngoài phạm vi

Các bản fork của DEX (PancakeSwap, Sushi, factory tự dựng), multi-hop hoặc định tuyến, quản lý thanh khoản, chọn pool v2/v3 theo cặp token, token thu phí khi chuyển (fee-on-transfer).

## Tiêu chí thành công

- [ ] Spike ở phase 1 trên fork: các swap v2 và v3 thật trên fork Base thành công với layout 5 trường.
- [ ] Dán pool v3 WETH/USDC 0.05% của Base hiện `v3` và `0.05%`; dán một pair v2 hiện `v2` và `0.3%`; dán một ERC20 hoặc địa chỉ không thuộc factory thì bị từ chối kèm thông báo rõ ràng.
- [ ] `npm run test:fork` qua 6 test v4 hiện có cùng ít nhất 6 test v2/v3 mới.
- [ ] `npm test`, `npm run typecheck`, `npm run build` qua.

## Ghi chú triển khai (2026-11-13)

- Điểm chặn ở phase 1 đã qua: các swap V3 và V2 5 trường dựng tay thành công qua router bản gốc trên fork Base (`tests/fork/v2-v3-layout.fork.test.ts`).
- v3 có trên 20 trong 22 chain, không phải 16: các trang v3 của Arbitrum, Base, Ethereum và Unichain cũng liệt kê testnet Sepolia của chúng.
- `wrappedNative` được đọc từ `PositionManager.WETH9()` trên cả 22 chain. Celo (CELO vốn đã là ERC20) và Tempo (native là `USD`) được đặt `nativeWrap: false`.
- Mã theo từng version nằm trong `src/pools/swap.ts` (trạng thái, báo giá, kế hoạch router, event Swap) và `src/pools/pool-ref.ts` (PoolRef, nhận diện) thay vì các file trạng thái/báo giá/kết quả riêng cho từng phase; `src/v4/router.ts` giờ dựa trên `src/router/commands.ts` với đầu ra giống hệt từng byte (unit test của nó không đổi).
- Wrap native với payNative luôn thêm `UNWRAP_WETH(MSG_SENDER, 0)` (cả exact input), nên không có wrapped native nào nằm lại trong router.
- Exact output của v2 có thể giao nhiều hơn một chút so với yêu cầu (module V2 của router tính lại đầu ra từ số dư của pair); test fork khẳng định nhận ít nhất đúng lượng yêu cầu.
- Test từ chối pool không thuộc factory deploy `test-fork/src/FakeV3Pool.sol` lên fork.

## Review khi triển khai (2026-11-13)

Review độc lập: `plans/reports/code-reviewer-261113-1200-v2-v3-review.md`. Logic swap, wrap/unwrap native, kiểm tra factory, toán báo giá và đầu ra v4 giống hệt từng byte đều được xác nhận là đúng. Đã sửa: trên Sepolia, factory v2 của router khác với factory trong tài liệu Uniswap, nên một pair theo factory trong tài liệu sẽ được báo giá nhưng lại swap vào pair khác; v2 giờ không còn được cung cấp trên Sepolia (15 chain có v2, v3 không đổi ở mức 20). Cũng đã sửa: chữ giới thiệu còn ghi "chỉ v4", phần kiểm tra swappable bị lặp, chú thích `wrappedNative` của Tempo/Celo. Không đổi: hai đường chưa có test fork (v2 trả bằng native, exact input nhận native; chỉ mới đọc code để kiểm tra); giới hạn nhập tay giữ nguyên chữ khi đổi chiều hoặc chế độ; các mục pool gần đây của v2/v3 sẽ làm hỏng nếu quay lại bản build trước.

**Quyết định dành cho người dùng:** để bật lại v2 trên Sepolia, đặt `v2Factory` thành factory của chính router (`0xB7f907f7A9eBC822a80BD25E224be42Ce0A698A0`, khớp với `DeploySepolia.s.sol` ở upstream) thay vì địa chỉ trong tài liệu; cách này lệch khỏi quy tắc "địa chỉ lấy từ tài liệu Uniswap".

## Nhật ký kiểm định

### Phiên 1 (2026-11-13)

- Đã xác minh: layout router V2/V3 5 trường và path `address[]` của v2 ở commit 5aefc7e; input của WRAP_ETH/UNWRAP_WETH/SWEEP; danh sách chain deployment v2/v3 và factory/QuoterV2 của v3 theo từng chain từ tài liệu Uniswap.
- Chưa xác minh cho đến khi chạy phase 1: router bản gốc đã deploy trên Base có nhận layout đó hay không (spike ở phase 1 là điểm chặn), và `WETH9()` trên Robinhood Chain và Tempo.
- Không còn quyết định mở: mục đích, dán và tự nhận diện, chỉ factory chính thức và lựa chọn native/wrapped đều đã được người dùng xác nhận trong buổi advise, nên không hỏi thêm câu nào.

## Việc còn mở

- Token fee-on-transfer nằm ngoài phạm vi; một token của team có thuế chuyển có thể làm exact output thất bại hoặc nhận ít hơn với exact input.
