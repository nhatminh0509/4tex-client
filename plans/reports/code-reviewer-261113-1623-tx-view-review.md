# Review tính năng "Transaction view" (chưa commit)

Ngày: 2026-11-13 (Asia/Saigon). Branch `feat/v4-single-pool-swap-page`. Plan: `plans/261113-0901-view-transaction/plan.md`.

## Phạm vi

- File: `src/explorer/*`, `src/router/decode-commands.ts`, `src/lib/{abi-store,hash-route}.ts`, `src/hooks/use-tx-details.ts`, `src/components/tx-view/*.tsx`, `src/App.tsx`, `src/components/{swap-form,swap-history,tx-result}.tsx`, `src/v4/router.ts`, README, `.env.example`.
- Khoảng 2.300 dòng mới (không tính test và CSS).
- Lưu ý: trong lúc review, `src/components/tx-view/tx-view.tsx`, `event-list.tsx`, `builtin-abis.ts` và `ui.tsx` đang được sửa song song (đổi sang giao diện có tab). Số dòng của `tx-view.tsx` lấy theo bản lúc khoảng 16:30; logic trong `src/explorer/*` và `use-tx-details.ts` không đổi trong lúc review.
- Kiểm tra đã chạy: `npx tsc --noEmit` không lỗi; `npx vitest run` qua 85/85 test. Không chạy `test:fork`. Có chạy thêm một probe trong scratchpad (không nằm trong repo) để xác nhận phát hiện #2.

## Đánh giá chung

Lõi decode được viết cẩn thận: chọn ứng viên chữ ký theo kiểu re-encode khớp chính xác, `strict` khi decode log, tránh cache bị nhiễm do abort, và route dùng hash. Tuy vậy vẫn còn hai lỗi ảnh hưởng tới tính đúng đắn mà người dùng thấy được: trace của tx trước bị hiển thị dưới tx sau, và một ABI dán sai định dạng làm hỏng toàn bộ trang. Ngoài ra có một vấn đề về độ tin cậy: cache ABI lưu cả các lỗi tạm thời và giữ chúng đến hết phiên. Không tìm thấy lỗ hổng XSS.

## Các phát hiện, xếp từ nặng nhất

### 1. [High] Trace của tx trước bị hiển thị cho tx sau (`keepPreviousData` dùng chung cho mọi hash)

- Vị trí: `src/hooks/use-tx-details.ts:81` (`placeholderData: keepPreviousData` của query `trace`); `src/components/tx-view/tx-view.tsx:89-90` (gộp `traceContracts` mà không kiểm tra điều kiện) và `:424`.
- Nguyên nhân: `useTxDetails` nằm trong `TxView`. Component này không bị remount khi đổi hash; chỉ `TxBody` có `key`. Vì vậy observer của query trace vẫn giữ dữ liệu cũ. Với TanStack Query v5, query bị tắt (`enabled: false`) vẫn ở trạng thái `pending`, nên `keepPreviousData` vẫn trả về dữ liệu của query trước.
- Tình huống lỗi:
  1. Mở tx A và bấm "Load trace" để tải trace của A.
  2. Dán hash B rồi bấm View. Tab "Contracts & ABI" của B lúc này liệt kê thêm toàn bộ contract trong trace của A, và số trên chấm "thiếu ABI" cũng tính cả chúng.
  3. Bấm "Load trace" cho B. Trong lúc RPC đang trace (có thể mất vài giây), `trace.data?.status === 'ok'` vẫn đúng với dữ liệu của A, nên cây call của A được vẽ như thể là trace của B. Spinner vẫn quay nhưng nội dung đã sai.
  - Đổi chain cũng gặp lỗi tương tự.
- Cách sửa: chỉ giữ dữ liệu cũ khi cùng `chainId` và `hash`, giống query `tx`:
  ```ts
  placeholderData: (prev, q) => (q?.queryKey[1] === chainId && q?.queryKey[2] === hash ? prev : undefined),
  ```
  Đồng thời chỉ gộp `traceContracts` khi `details.traceRequested && !trace.isPlaceholderData`. Nên thêm test cho hook này (ví dụ `renderHook` với hai hash) vì hiện chưa có test nào.

### 2. [High] Một ABI dán sai định dạng làm hỏng toàn bộ trang tx, với thông báo lỗi gây hiểu nhầm

- Vị trí: `src/lib/abi-store.ts:27-37` (`parseAbiText` chấp nhận mọi mảng); `src/explorer/decode.ts:40` và `:72` (`toFunctionSelector` / `toEventSelector` được gọi trong `filter`, nằm ngoài `try`).
- Đã xác nhận bằng probe: `decodeCall([{type:'function',name:'x'}], …)` và `decodeLog([{type:'event',name:'E'}], …)` đều throw.
- Tình huống lỗi: người dùng dán ABI viết tay có mục `function` hoặc `event` thiếu `inputs`. Có thể dán ở tab Contracts, hoặc ở ô "Hook ABI" của swap form vì hai nơi giờ dùng chung store, và ô này lưu sau mỗi lần gõ phím. Khi đó:
  - `decodeTx` reject, query `tx` lỗi, và trang báo "Could not read the transaction from the RPC: …", trong khi RPC không có lỗi gì.
  - Trang không còn đường sửa: tab Contracts nằm trong nhánh đã decode thành công nên không được render, người dùng không thể xóa ABI vừa dán.
  - ABI được lưu trong localStorage, nên lỗi lặp lại với mọi tx chạm tới địa chỉ đó trên chain đó, kể cả sau khi tải lại trang.
  - ABI từ explorer (`asAbi` chỉ kiểm tra "mảng không rỗng") cũng có thể gây lỗi tương tự.
- Cách sửa:
  - Kiểm tra ở ranh giới dữ liệu. Trong `parseAbiText` và `asAbi`, lọc hoặc từ chối từng item bằng `try { formatAbiItem(item) }`, hoặc kiểm tra `type`/`name`/`inputs` là mảng. Báo lỗi cho người dùng thay vì lưu.
  - Đưa việc tính selector vào trong `try` ở `decodeCall` và `decodeLog`.
  - Tách lỗi decode khỏi lỗi RPC: gói phần decode của `details()` trong `try` và trả về `decoded: undefined` kèm thông báo, để overview và tab Contracts vẫn hiện.
  - Thêm unit test cho ABI hỏng.

### 3. [Medium-High] Cache scan lưu cả lỗi tạm thời thành "không có ABI" đến hết phiên

- Vị trí: `src/explorer/resolve-abi.ts:35-49`; `src/explorer/abi-sources.ts:37-47` (lỗi mạng, timeout và mọi status khác 2xx đều trả về `undefined`) và `:83` (Etherscan trả `status: '0'`, `"Max rate limit reached"`, thì cũng thành `undefined`).
- Tình huống lỗi: `resolveContracts` gọi song song cho mọi địa chỉ của tx, và trace có thể có hàng chục địa chỉ. Gói miễn phí của Etherscan chỉ cho vài request mỗi giây, và Sourcify/Blockscout cũng có thể trả 429 hoặc 5xx, hoặc mạng chập chờn trong 8 giây. Khi đó `scan()` lưu `null` vào `scanCache` và giữ đến khi tải lại trang. Nút "Retry", `abisChanged()` và việc mở tx khác đều đọc lại `null` đó. Kết quả là contract đã verify vẫn hiện "No ABI" hoặc "Guessed" một cách âm thầm.
- Cách sửa: phân ba trạng thái.
  - "Tìm thấy" và "chắc chắn chưa verify" (404 của Sourcify hoặc Blockscout, Etherscan báo source chưa verify): được cache.
  - "Lỗi tạm thời" (lỗi mạng, timeout, 429, 5xx, rate limit của Etherscan): throw, và xóa entry khỏi `scanCache` khi promise kết thúc với kết quả này.
  - Có thể gọi `clearAbiCache` hoặc chỉ xóa các entry miss khi người dùng bấm Retry. Nên giới hạn số request đồng thời tới explorer.
- Test cần thêm: nguồn đầu tiên lỗi tạm thời, lần gọi sau phải thử lại.

### 4. [Medium] Đọc slot proxy gây ra quá nhiều RPC call và thất bại âm thầm trên RPC public/non-archive

- Vị trí: `src/explorer/resolve-abi.ts:103-104`, `src/explorer/proxy.ts:27-28` (lỗi bị nuốt), `src/wagmi.ts:17` (`http()` không bật `batch`).
- Tình huống lỗi: mọi địa chỉ không phải built-in và không được explorer báo implementation đều tốn 3 lần `eth_getStorageAt` tại block của tx, cộng thêm `readContract` nếu dùng beacon. Tất cả chạy song song và không gộp batch. Một trace 30 địa chỉ tạo khoảng 90 request cùng lúc.
  - RPC public (ví dụ của Base) dễ trả 429. Lỗi này bị đổi thành `undefined`, nên proxy không được nhận ra mà không có dấu hiệu gì.
  - RPC non-archive không đọc được state ở block cũ (thường quá khoảng 128 block). Với tx cũ, việc nhận diện proxy qua slot vì vậy bị tắt hoàn toàn. README chưa ghi giới hạn này.
- Cách sửa: bật `http(url, { batch: true })` hoặc giới hạn số request đồng thời. Nếu đọc tại `blockNumber` lỗi thì thử đọc ở `latest` (và ghi rõ trong README rằng kết quả có thể là implementation hiện tại). Bỏ qua việc đọc slot cho địa chỉ không có code (EOA), có thể dùng `getCode` hoặc dựa vào việc explorer báo không phải proxy.

### 5. [Medium] Lý do revert lấy từ việc replay ở `blockNumber - 1` nhưng được hiển thị như kết quả chắc chắn, và thông báo khi replay thành công bị sai

- Vị trí: `src/hooks/use-tx-details.ts:43-46`, `src/v4/result.ts:57`, `src/components/tx-view/tx-view.tsx:299-310`.
- Tình huống lỗi:
  - Các revert phụ thuộc state, như slippage, `deadline`, hoặc khi tx đứng sau tx khác trong cùng block, có thể replay ra lý do khác. Trang vẫn hiện "Fail with error '…'" như thể đó là lý do thật.
  - Nếu replay chạy thành công (không revert), `revertDataOfTx` trả `undefined`. Trang khi đó báo "the RPC could not replay the transaction", điều này không đúng.
  - Khi trace đã tải, revert data thật nằm ở `root.output` nhưng không được dùng.
- Cách sửa:
  - Khi có trace với `status: 'ok'` và root bị revert, dùng `root.output` làm nguồn chính.
  - Gắn nhãn "replayed" cho lý do lấy từ replay.
  - Phân biệt hai trường hợp "replay không revert" và "replay lỗi RPC" bằng cách trả về union từ `revertDataOfTx` hoặc từ một wrapper mới, để không ảnh hưởng swap form.

### 6. [Medium, cần người dùng quyết định] ABI hook từ swap form giờ thay thế ABI đã verify trong trang tx

- Vị trí: `src/components/swap-form.tsx:331` (lưu sau mỗi lần gõ phím vào store chung), `src/explorer/resolve-abi.ts:78-79` (ABI người dùng là `final`).
- Bối cảnh:
  - Quyết định đã chốt: ABI dán tay thay thế ABI từ scan.
  - Hệ quả có thể chưa được lường tới: placeholder của ô "Hook ABI" gợi ý dán một ABI chỉ có error (`[{"type":"error","name":"Blocked",...}]`). Người dùng làm theo sẽ mất phần decode function và event của hook trong trang tx, dù hook đã verify trên Sourcify. Ngoài ra, một chuỗi tạm thời vẫn hợp lệ trong lúc gõ (ví dụ `[]`) cũng sẽ thay thế ABI verify. `AbiInput` cũng cho lưu `[]` (`abi-input.tsx:15`).
- Các lựa chọn:
  - (a) Giữ nguyên, và ghi rõ trong tab Contracts rằng ABI của người dùng đang che ABI đã verify.
  - (b) Riêng ABI dán từ ô Hook ABI thì gộp (`mergeAbis(user, scan)`).
  - (c) Không cho lưu ABI rỗng.
- Không tự đảo quyết định; chờ người dùng chọn.

### 7. [Low-Medium] Mỗi lần lưu ABI lại gọi `debug_traceTransaction`

- Vị trí: `src/hooks/use-tx-details.ts:72` (`abiVersion` nằm trong queryKey của trace).
- Tình huống: sau khi đã tải trace, mỗi lần bấm "Save and decode" hoặc "Remove your ABI" lại gọi trace lần nữa. Đây là đúng loại call nặng mà quyết định "chỉ tải trace khi bấm" muốn hạn chế.
- Cách sửa: tách query trace thô (key không có `abiVersion`) khỏi bước decode (query phụ thuộc hoặc `useMemo` trên kết quả thô và `abiVersion`).

### 8. [Low-Medium] Đồng bộ chain theo route trong `App.tsx` chạy sau lần render đầu

- Vị trí: `src/App.tsx:14` và `:21-26`.
- Tình huống: mở link `#/tx/<hash>?chain=1` khi chain mặc định là 8453. Lần render đầu tạo query `['tx', 8453, hash]` và gọi `getTransaction`/`getTransactionReceipt` trên sai chain, rồi effect mới chuyển sang chain 1. Kết quả `not-found` của chain sai được cache với `staleTime: Infinity`. Lỗi này không gây vòng lặp: `changeChain` dùng `navigate(replace)` cùng chain nên effect không chạy lại. Tuy vậy, mỗi lần mở link vẫn tốn RPC vô ích, và cần `eslint-disable` cho effect.
- Cách sửa: khởi tạo state chain từ route, `useState(() => parseRoute(location.hash).chainId ?? DEFAULT_CHAIN_ID)`, và giữ effect chỉ cho các lần đổi hash về sau.

### 9. [Low] Frame CREATE/CREATE2 trong trace bị decode như một function call

- Vị trí: `src/explorer/trace.ts:127`, `:129`, `:137`.
- Tình huống: frame CREATE có `to` là địa chỉ contract mới và `input` là init code (thường bắt đầu bằng `0x60806040`). Selector giả này được gửi tới openchain/4byte, và nếu cơ sở dữ liệu có chữ ký trùng thì frame bị gắn tên "Guessed" sai. Ngoài ra, chỉ frame gốc được kiểm tra `isHex(input)` (`:73`). Một frame con thiếu `input` sẽ làm `size(undefined)` throw và cả trace báo lỗi.
- Cách sửa: bỏ qua decode call cho `type` bắt đầu bằng `CREATE` hoặc `SELFDESTRUCT`, và chuẩn hóa `input ?? '0x'` cho mọi frame.

### 10. [Low] Decode action V4 không kiểm tra layout có khớp hay không

- Vị trí: `src/router/decode-commands.ts:107-115` và `:66-71`.
- Tình huống: `EXACT_IN_SINGLE`/`EXACT_OUT_SINGLE` dùng layout cũ (trước khi có `minHopPriceX36`). Tx tới các Universal Router đời mới (resolve qua Sourcify vẫn ra tên `execute`) sẽ báo lỗi decode, hoặc tệ hơn là decode được nhưng thiếu hay lệch trường mà không có cảnh báo.
- Cách sửa: re-encode `values` theo layout rồi so với `raw`, giống `decodeCall`. Nếu không khớp thì hiện "layout mismatch" kèm dữ liệu thô.

### 11. [Low] Trace lỗi hoặc timeout không có cách thử lại

- Vị trí: `src/hooks/use-tx-details.ts:82` (`retry: false`), `tx-view.tsx:428-431`.
- Tình huống: trace của tx lớn vượt timeout 10s mặc định của viem sẽ báo lỗi. `traceFor` đã được đặt nên nút "Load trace" không hiện lại, và chỉ tải lại trang mới thử được.
- Cách sửa: hiện nút Retry gọi `trace.refetch()` khi `status: 'error'` hoặc khi có `trace.error`.

### 12. [Low] Dùng `COMMON_ABI` làm dự phòng nhưng gắn nhãn "Built-in"

- Vị trí: `src/explorer/decode.ts:159`.
- Tình huống: một contract không verify, hoặc contract độc hại phát event có cùng topic `Transfer`/`Approval`, được decode bằng `COMMON_ABI` và hiện badge "Built-in". Badge này ngụ ý ABI tin cậy do app cung cấp cho đúng contract đó. "Transaction Action" (`tx-view.tsx:156-162`) cũng lấy transfer đầu tiên từ hoặc tới người gửi, nên token rác phát `Transfer` có thể làm câu tóm tắt "Swap" sai.
- Cách sửa: dùng một nguồn riêng (ví dụ `'common'`, nhãn "Common ABI"). Với "Transaction Action", nên ưu tiên các token đã có metadata, hoặc ghi rõ đây là ước lượng.

## Bảo mật

- XSS: không có `dangerouslySetInnerHTML`. Mọi chuỗi decode (tên hàm hay tham số lấy từ cơ sở dữ liệu chữ ký, giá trị `string`, lý do revert) đều được render dưới dạng text của React. Các `href` đều ghép từ URL explorer trong cấu hình chain với địa chỉ đã checksum, hash hex hoặc block number. Hash lấy từ localStorage (lịch sử swap) được đặt sau `#/tx/`, nên không thể thành `javascript:`. Không có vấn đề.
- Dữ liệu không tin cậy từ cơ sở dữ liệu chữ ký: được parse bằng `parseAbiItem` trong `try`, và `choose()` bị chặn ở k ≤ 3. Chi phí CPU vẫn chấp nhận được. Riêng ABI từ explorer thì chưa được kiểm tra (xem #2).
- API key: `VITE_ETHERSCAN_API_KEY` chỉ được gửi tới `api.etherscan.io`, không xuất hiện trong log hay thông báo lỗi. Cách dùng khớp với những gì README và `.env.example` mô tả.
- Quyền riêng tư (ghi nhận, không phải lỗi): địa chỉ contract, selector và topic của tx đang xem được gửi tới Sourcify, Blockscout, Etherscan, openchain và 4byte. README nêu các nguồn này nhưng chưa nói rõ là dữ liệu tx được gửi cho bên thứ ba.

## Hồi quy

- Ô "Hook ABI" của swap form vẫn đọc được khóa cũ `v4-hook-abi:*` (`abi-store.ts:10`), và khóa cũ bị xóa khi lưu, tức là được migrate. Có test. Không có hồi quy, ngoài tác động chéo nêu ở #6.
- `swap-history.tsx` và `tx-result.tsx`: hash giờ luôn là link trong app, icon explorer đặt bên cạnh, đúng quyết định. `TxResult` chỉ có một chỗ gọi và chỗ đó đã truyền `chainId`.
- `src/v4/router.ts`: chỉ thêm `export`, không đổi hành vi.

## Các trường hợp biên phát hiện khi scout

- Observer của `useTxDetails` sống lâu hơn `TxBody` có key, nên có rò rỉ dữ liệu placeholder (#1).
- Store ABI dùng chung giữa swap form và trang tx (#2, #6).
- Gọi song song không giới hạn tới explorer và RPC (#3, #4).
- Replay ở block trước khác với thứ tự thực thi thật trong block (#5).
- Frame tạo contract trong trace (#9).

## Thiếu test cho các đường có rủi ro

- `use-tx-details.ts`: chưa có test nào (dữ liệu cũ khi đổi hash hoặc chain, re-decode khi `abiVersion` đổi).
- `App.tsx`: đồng bộ chain theo route.
- `resolve-abi.ts`: nguồn lỗi tạm thời rồi gọi lại.
- `abi-store.ts` và `decode.ts`: ABI sai định dạng.
- `use-tx-details.ts` (`details`): tx revert có và không có replay data.
- `trace.ts`: frame CREATE và frame thiếu `input`.

## Các việc nên làm, theo thứ tự

1. Sửa #1: dùng placeholder có kiểm tra key và chỉ gộp `traceContracts` khi `traceRequested`.
2. Sửa #2: kiểm tra ABI ở ranh giới dữ liệu, đưa tính selector vào `try`, và tách lỗi decode khỏi lỗi RPC.
3. Sửa #3: không cache lỗi tạm thời và cho Retry xóa các entry miss.
4. Hỏi người dùng về #6, rồi xử lý tiếp #4, #5, #7.
5. Các mục Low (#8 đến #12) khi có thời gian.

## Số liệu

- Typecheck: 0 lỗi (`npx tsc --noEmit`).
- Unit test: 85/85 qua (`npx vitest run`). Chưa đo coverage.
- Lint: không chạy (repo chưa có script lint).

## Câu hỏi còn mở

- #6: ABI hook dán ở swap form có nên tiếp tục thay thế ABI đã verify trong trang tx không?
- `api.openchain.xyz`: plan đã xác minh host này vào ngày 2026-11-13. Cơ sở dữ liệu chữ ký của openchain đã được chuyển sang Sourcify, nên cần theo dõi xem host cũ có còn là endpoint chính thức hay chỉ là redirect, để 4byte không trở thành nguồn duy nhất mà không ai biết.
