---
phase: 2
title: "Decode input, log, revert và lệnh router"
status: completed
priority: P1
effort: "1d"
dependencies: [1]
---

# Phase 2: Decode input, log, revert và lệnh router

## Goal

Từ một tx hash, dựng được dữ liệu cho trang: tổng quan, input đã decode (gồm từng lệnh Universal Router), event log đã decode, token transfer có symbol/decimals, và lý do revert. Mỗi mục ghi rõ nguồn ABI đã dùng.

## Files to Create / Modify

- Create: `src/explorer/load-tx.ts`: `loadTx(client, hash)` gọi song song `getTransaction`, `getTransactionReceipt` và `getBlock` (lấy timestamp). Hash không tìm thấy thì trả `{ notFound: true }`; tx đang pending thì chưa có receipt và trả về trạng thái `pending`.
- Create: `src/explorer/decode.ts`:
  - `decodeCall(abi, data)` → `{ name, args: {name, type, value}[] } | undefined`.
  - `decodeLog(abi, log)` → tương tự, kèm `indexed`.
  - `decodeWithSignatures(candidates, data | log)`: dựng ABI từ chữ ký văn bản bằng `parseAbiItem` rồi thử từng ứng viên; ứng viên decode được thì gắn nhãn `guessed`. Event dạng chữ ký không có thông tin `indexed`, nên thử các tổ hợp `indexed` khớp với số topic.
  - `decodeTx(tx, receipt, resolver)`: gom toàn bộ địa chỉ (`to` và địa chỉ của các log), gọi `resolveAbi` song song (ở block của tx), rồi tra chữ ký một lần cho những selector/topic còn sót.
- Create: `src/explorer/transfers.ts`: lọc `Transfer(address,address,uint256)` có 3 topic (ERC20, bỏ qua ERC721 có 4 topic), đọc `symbol`/`decimals` bằng multicall (lỗi thì hiện địa chỉ rút gọn và số thô), và lấy chênh lệch ETH native từ `value` của tx.
- Create: `src/explorer/revert.ts`: tx bị revert thì dùng `revertDataOfTx` (`src/v4/result.ts`) rồi `decodeRevert` với ABI của `to` và các ABI đã resolve. Không lấy được revert data (RPC không replay được) thì ghi rõ "revert reason unavailable".
- Create: `src/router/decode-commands.ts`: tách `commands` của `execute(bytes,bytes[],uint256)` (và overload 2 tham số) theo từng byte. Bit `0x80` là cờ `allowRevert`; 6 bit thấp là loại lệnh. Decode input cho các lệnh có trong `COMMANDS` (theo layout 5 trường của router bản gốc). `V4_SWAP` thì decode thêm `actions` và params của các action trong `ACTIONS` (`src/v4/router.ts`). Lệnh hoặc action không biết thì hiện tên từ bảng tên (lấy từ `Commands.sol`/`Actions.sol`) cùng input thô.
- Modify: `src/router/commands.ts` và `src/v4/router.ts`: chỉ export thêm bảng tên và kiểu param để decoder dùng lại, không đổi đầu ra encode.
- Create tests: `src/explorer/decode.test.ts`, `src/explorer/transfers.test.ts`, `src/router/decode-commands.test.ts`.

## Tasks & Steps

1. `decode-commands.ts`: test vòng (encode bằng `toRouterPlan` của app → decode ra đúng lệnh và đúng tham số) cho v4 exact in/out, v3 với wrap/unwrap, v2, và cờ `allowRevert`.
2. `decode.ts`: test bằng ABI `erc20Abi`/`poolManagerAbi` với log thật, chụp từ một receipt swap trên Base và đặt trong test. Test trường hợp không có ABI nhưng có chữ ký: selector trùng nhiều ứng viên thì chọn cái decode được.
3. `transfers.ts`: test bỏ qua ERC721 và giữ đúng thứ tự log.
4. `revert.ts`: dùng lại `decodeRevert`; test với một `WrappedError` lồng lỗi hook (dữ liệu lấy từ test có sẵn trong `src/v4/errors.test.ts`).
5. `load-tx.ts`: kiểm tra định dạng hash bằng `isHash`; hash sai định dạng thì báo lỗi trước khi gọi RPC.

## Verification

- `npm test`, `npm run typecheck`.
- Tiêu chí chấp nhận 1, 5, 7 và 8 (theo báo cáo brainstorm) được kiểm tra ở mức hàm. UI kiểm tra ở phase 4.

## Risks

- Event dạng chữ ký không có `indexed`: số tổ hợp nhỏ (tối đa 3 topic) nên thử hết.
- Tx tạo contract (`to = null`): hiện "Contract creation" cùng `contractAddress` của receipt, và không decode input.

## Todo

- [x] `decode-commands.ts` cùng test vòng encode/decode
- [x] `load-tx.ts` (không tìm thấy, pending, hash sai định dạng)
- [x] `decode.ts` (input, log, chữ ký `guessed`)
- [x] `transfers.ts`
- [x] `revert.ts`
- [x] Unit test và typecheck qua
