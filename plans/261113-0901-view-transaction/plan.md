---
title: "Xem transaction như trang explorer"
description: "Thêm tab Transaction để xem một tx đã decode (input, lệnh Universal Router, event, token transfer, revert, call trace khi RPC hỗ trợ), với ABI lấy từ người dùng, ABI có sẵn, Sourcify, Blockscout, Etherscan và cơ sở dữ liệu chữ ký."
status: completed
priority: P2
effort: 4d
branch: feat/v4-single-pool-swap-page
tags: [feature, frontend, web3, explorer]
blockedBy: []
blocks: []
created: 2026-11-13
---

# Xem transaction như trang explorer

## Tổng quan

Thêm tab **Transaction** để xem một tx đã decode: input (gồm từng lệnh Universal Router và action của V4_SWAP), event, token transfer, revert, và call trace khi RPC hỗ trợ. ABI lấy từ người dùng, từ ABI có sẵn trong code, từ Sourcify, Blockscout, Etherscan, và cuối cùng là cơ sở dữ liệu chữ ký. Phạm vi đã chốt trong [brainstorm-261113-1557-view-transaction.md](../reports/brainstorm-261113-1557-view-transaction.md).

## Các phase

| # | Phase | Status |
|---|-------|--------|
| 1 | [Store ABI và các nguồn ABI](./phase-01-start.md) | Completed |
| 2 | [Decode input, log, revert và lệnh router](./phase-02-decode-input-logs-and-router.md) | Completed |
| 3 | [Call trace khi RPC hỗ trợ](./phase-03-trace-when-rpc-supports.md) | Completed |
| 4 | [Tab Transaction và hash route](./phase-04-tx-tab-and-hash-route.md) | Completed |
| 5 | [Test fork, tài liệu và review](./phase-05-fork-tests-docs-and-review.md) | Completed |
| 6 | [Thư viện ABI và decode lồng nhau theo selector](./phase-06-abi-library-and-nested-decoding.md) | Completed |
| 7 | [Tên contract từ nguồn công khai, cache trong trình duyệt](./phase-07-contract-names.md) | Completed |
| 8 | [Cache 5 phút qua reload và nút Refresh](./phase-08-page-cache-and-refresh.md) | Completed |
| 9 | [Thư viện ABI có tên và gán alias cho contract](./phase-09-abi-library-with-aliases.md) | Completed |
| 10 | [Menu lên header và tên dự án](./phase-10-header-navigation.md) | Completed |
| 11 | [Label, màu và highlight khi hover cho địa chỉ](./phase-11-address-labels-and-highlight.md) | Completed |

Các phase chạy theo thứ tự. Phase 2 và 3 chỉ phụ thuộc phase 1 và không sửa chung file nào, nên có thể chạy song song. Phase 4 cần cả 1, 2 và 3.

## Quyết định đã chốt với người dùng

- Nguồn ABI: ABI người dùng dán → ABI có sẵn → Sourcify → Blockscout → Etherscan V2 (chỉ khi có `VITE_ETHERSCAN_API_KEY`) → openchain/4byte (nhãn "guessed").
- Call trace chỉ chạy khi RPC hỗ trợ `debug_traceTransaction`. Khi không hỗ trợ thì hiện phần cơ bản kèm ghi chú.
- Giao diện: một tab mới cạnh tab Swap, URL `#/tx/<hash>` (có thể thêm `?chain=<id>`). Không thêm thư viện router.
- Có fallback qua cơ sở dữ liệu chữ ký công khai.

## Sự thật đã xác minh (2026-11-13)

- Sourcify `GET https://sourcify.dev/server/v2/contract/{chainId}/{address}?fields=abi,proxyResolution` trả về 200 kèm `access-control-allow-origin: *`, và 404 khi chưa verify. `proxyResolution` đã chứa implementation; ví dụ USDC trên Base là `ZeppelinOSProxy`, không dùng slot EIP-1967.
- Etherscan V2 `api.etherscan.io/v2/api?chainid=…&module=contract&action=getabi` mở CORS `*`. Không có key thì trả `Missing/Invalid API Key`.
- openchain `api.openchain.xyz/signature-database/v1/lookup?function=…&event=…` và 4byte `/api/v1/signatures/?hex_signature=…` đều mở CORS `*`.
- Blockscout không ổn định khi gọi bằng curl: `eth`, `unichain`, `base-sepolia` và `eth-sepolia` trả 200; `base` và `arbitrum` trả 403 (thử thách Cloudflare); `optimism` trả 301. Phase 1 phải kiểm tra lại từ trình duyệt.
- Có sẵn để dùng lại: `KNOWN_ERRORS_ABI`/`decodeRevert` (`src/v4/errors.ts`), các ABI trong `src/v4/abi.ts`, `COMMANDS`/`ACTIONS` (`src/router/commands.ts`, `src/v4/router.ts`), store ABI hook (`src/lib/hook-abi-store.ts`), `rpcUrlFor` (`src/wagmi.ts`) và `revertDataOfTx` (`src/v4/result.ts`).

## Phân tích khả năng mở rộng

Ranh giới chung là "nguồn ABI cho một địa chỉ": `(chainId, address) → { abi, source, implementation? } | undefined`. Ngay bây giờ đã có năm nguồn thật (user, built-in, Sourcify, Blockscout, Etherscan), nên dùng một mảng resolver theo thứ tự là đủ; không cần registry hay plugin. Thêm một nguồn mới, chẳng hạn một API khác của nội bộ team, chỉ cần thêm một hàm vào mảng mà không phải sửa decoder hay UI. Phase 1 chứng minh điều này bằng unit test kiểm tra thứ tự ưu tiên và việc bỏ qua nguồn bị lỗi.

## Ngoài phạm vi

Trang address/block/token, danh sách tx theo địa chỉ, state diff, gas profiler, tự verify contract, proxy server để giấu key, chain ngoài `V4_CHAINS`.

## Tiêu chí thành công

- [ ] Tám tiêu chí chấp nhận trong báo cáo brainstorm đều đạt (các phase ghi rõ tiêu chí nào thuộc phase nào).
- [ ] `npm test`, `npm run typecheck`, `npm run build` qua; `npm run test:fork` qua cả test cũ lẫn test trace mới.
- [ ] Ô "Hook ABI" của swap form vẫn đọc được ABI đã lưu trước đây (khóa `v4-hook-abi:*`).

## Ghi chú triển khai (2026-11-13)

- Spike Blockscout gọi từ trình duyệt (built-in browser trên `localhost:5173`): có 15 chain trả JSON. `base` và `arbitrum` vẫn qua được dù curl bị 403; với OP thì `optimism.blockscout.com` không gọi được nhưng `explorer.optimism.io` thì được. Zora, X Layer, Avalanche, BNB, Monad, Tempo và Robinhood không có host nào dùng được nên không dùng Blockscout ở các chain này. Danh sách host nằm ở `BLOCKSCOUT_HOSTS` trong `src/explorer/abi-sources.ts`, không đặt trong `src/v4/chains.ts` như plan ban đầu, để bảng chain chỉ chứa địa chỉ contract.
- Tab Swap | Transaction được đặt trong `App.tsx` (một `nav.tabs` phía trên cột nội dung) thay vì trong `wallet-bar.tsx`, để topbar trên mobile không bị chật.
- Thêm `src/explorer/params.ts` (kiểu `DecodedParam` dùng chung cho decoder lệnh router và decoder ABI) cùng `COMMON_ABI` (các event ERC20/WETH, Swap của v2/v3, lỗi Uniswap) để decode được log của contract chưa có ABI riêng trước khi phải đoán theo chữ ký.
- Lỗi phát hiện khi kiểm tra trên trình duyệt và đã sửa: cache scan dùng chung bị gắn với `AbortSignal` của query, nên một query bị hủy (StrictMode hoặc refetch) sẽ cache luôn kết quả "không có ABI". Cache giờ không còn phụ thuộc signal của từng caller, mỗi nguồn tự có timeout 8s.
- RPC public của Base trả HTTP 401 `rejected due to request filter settings` cho `debug_traceTransaction`. Lỗi này giờ được xếp vào `unsupported`, và thông báo hiển thị nội dung lỗi của chính RPC.
- Khi nhiều chữ ký trùng selector (ví dụ `transfer(address,uint256)` và `many_msg_babbage(bytes1)`), decoder ưu tiên ứng viên mà khi encode lại cho ra đúng calldata.
- Fixture trace dùng trong unit test được dựng tay; trace thật được kiểm tra bằng fork test `tests/fork/tx-view.fork.test.ts`.
- Kết quả: `npm test` qua 85 test, `npm run test:fork` qua 17 test (15 cũ và 2 mới), `npm run build` qua. Đã kiểm tra trên trình duyệt với một swap v4 thật trên Base (`0xf1067d8a…c675402`): lệnh router và action được decode; WETH, hook và token có ABI từ Sourcify; ABI dán tay được ưu tiên và vẫn còn sau khi tải lại trang; trace hiện ghi chú "not available"; hash sai và hash không tồn tại đều có thông báo; ở độ rộng 375px không bị cuộn ngang.

## Giao diện kiểu explorer (2026-11-13, theo yêu cầu của người dùng)

Trang tx được làm lại theo bố cục trang tx của Etherscan nhưng giữ màu và chế độ sáng/tối của app, không dùng logo hay thương hiệu của Etherscan. Bố cục gồm tiêu đề "Transaction Details", các tab Overview / Logs (n) / Trace / Contracts & ABI, và overview dạng hai cột nhãn–giá trị. Overview có Status (kèm "Fail with error"), số Block Confirmations, Timestamp dạng "x ago (UTC)", Transaction Action (tóm tắt swap từ luồng token của người gửi), tên các contract Uniswap đã biết, danh sách ERC-20 Tokens Transferred, và "More Details" (Gas Limit & Usage, Gas Fees, Burnt Fees, Other Attributes, Input Data với ba chế độ Decoded / Default View / Original). Tab Logs có số log, Address, Name (`index_topic_N`), Topics đã decode và Data kèm nút chuyển Dec/Hex. Tham số kiểu tuple và mảng được xếp dọc để struct lồng nhau đọc được.

## Nút Add ABI (2026-11-13, theo yêu cầu của người dùng)

Mỗi contract chưa có ABI (không có ABI từ người dùng, trong app, Sourcify, Blockscout hay Etherscan) có nút "+ Add ABI" tại các chỗ: Interacted With trong Overview, thanh "View Input As" khi input chưa decode, tên event trong tab Logs, các frame trong Trace (trừ CREATE), và tab Contracts & ABI. Mọi nút mở chung một hộp thoại; lưu xong trang decode lại ngay. Đã kiểm tra trên một tx thật trên Base gọi tới contract chưa verify.

## Review khi triển khai (2026-11-13)

Review độc lập: `plans/reports/code-reviewer-261113-1623-tx-view-review.md` (12 phát hiện). Kết luận: không có XSS và không có hồi quy.

Đã sửa:
- (High) Trace của tx trước hiện dưới tx sau: raw trace và bản decode giờ là hai query tách nhau, chỉ giữ dữ liệu cũ khi cùng chain và hash. Lưu ABI chỉ decode lại trace, không gọi lại `debug_traceTransaction`.
- (High) ABI dán sai định dạng làm hỏng cả trang: `parseAbiText` kiểm tra từng item và từ chối ABI rỗng; việc tính selector không còn throw; lỗi decode hiện thành một thông báo riêng thay vì "Could not read the transaction from the RPC".
- (Medium-High) Cache scan giữ lỗi tạm thời: 404 và trạng thái "unverified" được coi là câu trả lời chắc chắn; timeout, 429, 5xx và lỗi `status: "0"` của Etherscan throw và không bị cache.
- (Medium) Đọc slot proxy quá nhiều: chỉ đọc khi không explorer nào biết contract; khi RPC không có state ở block cũ thì đọc ở block mới nhất.
- (Medium) Lý do revert: replay giờ báo rõ khi lần chạy lại không revert (một tx trước trong block đã đổi kết quả) và khi không có revert data. Khi trace đã tải, lý do revert lấy từ trace.
- (Low) Frame CREATE/SELFDESTRUCT không còn bị decode như function call, và frame thiếu `input` không làm hỏng cả trace. Trace lỗi có nút Retry. Chain lấy từ `?chain=` ngay ở lần render đầu.

Chưa sửa:
- (#6) Người dùng quyết định ngày 2026-11-13: **giữ cách thay thế**. ABI dán tay (kể cả ABI hook từ swap form) tiếp tục thay thế ABI từ explorer. Tab Contracts & ABI ghi rõ điều này cạnh mỗi địa chỉ đang dùng ABI của người dùng, và ô Hook ABI trong swap form có dòng nhắc dán ABI đầy đủ. ABI rỗng hoặc sai định dạng không che ABI đã verify.
- (Low) `COMMON_ABI` vẫn gắn nhãn "Built-in"; decode action V4 không kiểm tra layout của các phiên bản Universal Router mới hơn; câu tóm tắt "Swap" có thể sai khi có token rác; README chưa nói rõ địa chỉ và selector được gửi tới Sourcify/Blockscout/Etherscan/openchain.

Sau khi sửa: `npm test` qua 90 test, `npm run test:fork` qua 17 test, `npm run build` qua, và đã kiểm tra lại trên trình duyệt (một ABI sai định dạng trong localStorage không làm hỏng trang).

## Nhật ký kiểm định

### Phiên 1 (2026-11-13)

- Đã xác minh (curl có header `Origin`): CORS và định dạng phản hồi của Sourcify, Etherscan V2, openchain và 4byte; `proxyResolution` của Sourcify; Blockscout bị 403/301 trên một số host (kiểm tra lại ở spike của phase 1). Failed: 0.
- Quyết định của người dùng:
  1. ABI dán tay **thay thế** ABI từ scan, không gộp (phase 1).
  2. Call trace **chỉ tải khi bấm** "Load trace"; nếu đã biết RPC không hỗ trợ thì không hiện nút (phase 4).
  3. Hash trong lịch sử swap và khung kết quả mở trang tx **trong app**, có icon mở explorer bên ngoài đặt cạnh (phase 4).
- Rà toàn plan: các tham chiếu file khớp giữa các phase; phụ thuộc là 1 → (2, 3) → 4 → 5; không phase nào sửa trùng file với phase chạy song song (phase 2 sửa `src/router/*`, `src/v4/router.ts`, `src/explorer/{load-tx,decode,transfers,revert}.ts`; phase 3 chỉ sửa `src/explorer/trace*.ts`).

## Rủi ro chính

- Blockscout bị Cloudflare chặn khi gọi bằng fetch. Mỗi nguồn bị lỗi chỉ được bỏ qua, không làm hỏng việc decode.
- Trace qua `unlock`/callback của PoolManager rất sâu, nên mặc định thu gọn từ độ sâu 3.
- `VITE_ETHERSCAN_API_KEY` bị lộ trong bundle, cần cảnh báo trong README và `.env.example`.

## Việc còn mở

- `api.openchain.xyz` có còn là endpoint chính thức sau khi cơ sở dữ liệu chữ ký chuyển sang Sourcify hay không.
