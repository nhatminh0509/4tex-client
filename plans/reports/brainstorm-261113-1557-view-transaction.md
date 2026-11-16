# Brainstorm: tính năng "View transaction"

Ngày: 2026-11-13 · Branch: `feat/v4-single-pool-swap-page`

## Outcome

Trong app có thêm tab **Transaction**. Người dùng dán một tx hash (hoặc mở link `#/tx/<hash>`, hoặc bấm từ lịch sử swap), chọn chain, và xem chi tiết giống trang explorer:

- Tổng quan: trạng thái, block, thời gian, from/to, value, gas used/price, nonce, fee.
- Input đã decode (tên hàm và tham số). Universal Router được decode thêm từng lệnh trong `commands`, dùng lại `src/router/commands.ts`.
- Event log đã decode theo contract phát ra event. Token transfer ERC20 hiển thị kèm symbol/decimals.
- Lý do revert đã decode (dùng lại `decodeRevert`, kể cả lỗi bọc từ hook).
- Call trace lồng nhau với từng call và revert đã decode, **chỉ khi RPC của chain hỗ trợ** `debug_traceTransaction` (callTracer). Khi RPC không hỗ trợ thì ẩn phần trace, hiển thị một dòng ghi chú và vẫn có đủ phần cơ bản.

## Phân giải ABI (theo từng địa chỉ, theo thứ tự)

1. ABI người dùng dán, lưu theo `chainId + address` trong localStorage. Ô nhập có ngay cạnh mỗi địa chỉ chưa decode được.
2. ABI có sẵn trong code: PoolManager, Universal Router, Permit2, PositionManager, Quoter, ERC20 (`src/v4/abi.ts`, `src/v4/errors.ts`).
3. Scan: Sourcify (keyless) → Blockscout API của chain (keyless, nếu chain có instance) → Etherscan V2 (chỉ khi có `VITE_ETHERSCAN_API_KEY`). Kết quả được cache theo `chainId + address`.
4. Proxy: đọc slot EIP-1967 (implementation và beacon), lấy ABI của implementation rồi gộp với ABI của proxy.
5. Fallback chữ ký: tra selector hàm/error và topic0 event qua openchain.xyz (4byte làm dự phòng), hiển thị nhãn "guessed".

Mỗi kết quả decode ghi rõ nguồn ABI (user / built-in / Sourcify / Blockscout / Etherscan / guessed).

## Constraints

- Chỉ chạy phía client (SPA Vite, không có backend). Mọi API bên ngoài phải cho phép CORS từ trình duyệt.
- `VITE_ETHERSCAN_API_KEY` bị biên dịch vào bundle. README và `.env.example` phải ghi cảnh báo này giống như với `VITE_RPC_*`. Key là tùy chọn.
- Dùng viem (`decodeFunctionData`, `decodeEventLog`, `decodeErrorResult`) và RPC sẵn có trong `src/wagmi.ts`, kể cả override `VITE_RPC_<chainId>`, để fork anvil chạy được.
- Áp dụng cho 22 chain trong `V4_CHAINS`. Chain chưa có Blockscout thì bỏ qua bước đó.
- Store ABI dùng chung: tổng quát hóa `hook-abi-store.ts` thành store ABI theo địa chỉ để ô "Hook ABI" của swap form và trang tx đọc cùng một nguồn (DRY), đồng thời đọc được khóa cũ `v4-hook-abi:*`.
- Không thêm thư viện router; hash routing tự viết tối thiểu.

## Non-goals

- Trang address/block/token, danh sách tx theo địa chỉ, tìm kiếm tổng quát.
- State diff, storage changes, gas profiler.
- Tự verify contract hoặc upload source.
- Proxy server để giấu API key.
- Decode tx trên chain ngoài `V4_CHAINS`.

## Acceptance criteria

1. Mở `#/tx/<hash>` trên Base của một swap qua Universal Router: thấy input decode từng lệnh, event `Swap` của PoolManager và các `Transfer` có symbol.
2. Tx gọi contract chưa verify: dán ABI vào ô của địa chỉ đó thì input/log/revert được decode ngay, và vẫn còn sau khi tải lại trang.
3. Contract verify trên Sourcify hoặc Blockscout được decode mà không cần key. Với key Etherscan thì decode được contract chỉ verify trên Etherscan.
4. Proxy EIP-1967 verify được decode theo ABI của implementation.
5. Selector không có ABI vẫn hiện tên đoán được kèm nhãn "guessed", hoặc hex thô nếu không tìm được.
6. Trên anvil fork thì có call trace lồng nhau đã decode. Trên RPC public không hỗ trợ trace thì không có lỗi, chỉ có ghi chú "trace not available on this RPC".
7. Tx revert hiển thị lý do đã decode, kể cả lỗi hook dạng `WrappedError`.
8. Hash sai định dạng hoặc không tìm thấy trên chain đang chọn thì hiện thông báo rõ ràng.
9. `npm test` có unit test cho thứ tự phân giải ABI, phát hiện proxy, decode lệnh Universal Router, parse callTracer. Có thêm một fork test đọc trace thật. `npm run typecheck` và `npm run build` đều qua.

## Trade-offs (nguồn ABI, người dùng đã chọn "cả hai, có fallback")

| Nguồn | Phụ thuộc nhiều nhất vào | Hỏng đầu tiên khi |
|---|---|---|
| Sourcify | Contract đã được verify/mirror lên Sourcify | Contract chỉ verify trên Etherscan |
| Blockscout | Chain có instance Blockscout công khai, CORS mở | Chain không có instance hoặc bị rate limit |
| Etherscan V2 | Có key và gói của key phủ chain đó | Key free trên Base/OP/BSC/Avalanche, hoặc key bị lộ rồi bị lạm dụng |

Thêm fallback tốn thêm công nhưng mỗi lớp đều tháo ra được một cách độc lập, nên rủi ro thấp.

Better approaches: không có. Hướng đi đề xuất trùng với yêu cầu (bằng chứng: app không có backend; store ABI theo địa chỉ đã có sẵn và chỉ cần tổng quát hóa).

## Rủi ro còn mở

- Trace đi qua PoolManager `unlock` và callback có thể rất sâu. Cần thu gọn mặc định các mức sâu.
- Openchain/4byte có thể trả về nhiều chữ ký trùng selector. Thử decode từng chữ ký và chọn cái decode được.
- Chưa xác nhận được hết URL Blockscout cho 22 chain; sẽ kiểm tra khi lập plan.
