# Review code: trang swap Uniswap v4 vào đúng một pool

## Phạm vi
- File: src/v4/*.ts, src/hooks/*.ts, src/lib/*.ts, src/components/*.tsx, src/App.tsx, src/wagmi.ts, scripts/fork.sh, tests/fork/*.ts, test-fork/src/*.sol
- Plan: plans/261113-0331-v4-single-pool-swap-page (plan.md, phase-04)
- Các kiểm tra đã chạy: `npm run typecheck` qua; `npm test` 22/22 qua. Test fork không chạy lại vì cần RPC riêng.
- Chấp nhận như đã cho, không kiểm tra lại: mã byte của action và command, struct 5 trường, và khoản hoàn SWEEP với exact output.

## Tổng quan
Bộ encode đúng và gọn. Phép tính giới hạn làm tròn đúng hướng: mức nhận tối thiểu làm tròn xuống, mức gửi tối đa làm tròn lên. TAKE_ALL và SETTLE_ALL mang đúng giá trị min và max. Các rủi ro chính nằm ở tầng React. Swap có thể được gửi với giới hạn lấy từ báo giá của dữ liệu nhập cũ. Đường "Send anyway" bỏ qua mọi lớp bảo vệ. Revert của Quoter không bao giờ được giải mã, nên pool nào có hook revert bên trong Quoter đều không swap được từ trang này.

## Cao

### H1. Báo giá cũ đặt giới hạn slippage cho số lượng, chế độ, chiều hoặc hookData mới hơn (có thể mất tiền)
- swap-form.tsx:59, 67-69, 88, 93-95; use-quote.ts:21-24
- `amount` cập nhật theo từng phím gõ. Query báo giá được khóa theo một giá trị trễ 400 ms (`useDebounced`). Trong 400 ms đó, `quote.data` vẫn giữ kết quả của số lượng trước đó. Nên `limit` được tính từ báo giá cũ. Điều kiện chặn "Waiting for quote" không kích hoạt vì `quote.data` đã có. Sau đó `request()` ghép `amount` mới với `limit` cũ.
- Kịch bản: "1" ETH đã được báo giá (min out ≈ 2990 USDC). Người dùng đổi ô thành "10" và bấm Swap trong vòng 400 ms. Trang giả lập và gửi một swap exact input 10 ETH với `amountOutMinimum` ≈ 2990 USDC, tức slippage thực tế khoảng 90%. Giả lập qua nên không gì chặn giao dịch, và trên mainnet nó có thể bị sandwich. Dòng "Min received" cũng vẫn hiện giá trị cũ.
- Exact output hoạt động tương tự theo chiều ngược lại. Nếu người dùng giảm lượng out, `amountInMaximum` cũ và lớn hơn (và với đầu vào native là `value` cũ và lớn hơn) được dùng.
- Biến thể: đổi chế độ hoặc chiều làm thay đổi số thập phân của `exactTok` ngay lập tức (dòng 56/59). `mode` không được debounce còn `amount` thì có, nên yêu cầu báo giá trộn chế độ mới với bigint cũ, vốn được phân tích với số thập phân của token kia. Nếu yêu cầu đó trả về trước khi debounce kích hoạt thì một giới hạn của một số lượng hoàn toàn khác được hiện và được dùng.
- Biến thể: `hookData` được debounce cho báo giá (use-quote.ts:22) nhưng gửi đi ở dạng thô (swap-form.tsx:94). Hook có giá phụ thuộc vào hookData sẽ nhận giới hạn tính theo hookData trước đó.
- Cách sửa: trả dữ liệu nhập cùng với báo giá, ví dụ `{ ...quote, args }` từ queryFn. Chỉ nhận báo giá khi `args.amount === amount && args.mode === mode && args.zeroForOne === zeroForOne && args.hookData === hookData`. Nếu không thì đặt `limit` là undefined và giữ "Waiting for quote" làm điều kiện chặn. Hoặc dựng `request()` từ các giá trị đã debounce và chặn trong lúc chúng khác với giá trị trực tiếp.

### H2. Revert của Quoter không được giải mã, và hook revert trong Quoter khiến pool không swap được
- quote.ts:24-29; errors.ts:7-59; swap-form.tsx:87, 199, 235-243
- V4Quoter biến mọi revert không phải báo giá thành `UnexpectedRevertBytes(bytes revertData)` (`QuoterRevert.parseQuoteAmount` của v4-periphery). Nó cũng revert với `NotEnoughLiquidity(PoolId)` khi khớp một phần (`BaseV4Quoter._swap`). Cả hai lỗi đều không có trong `KNOWN_ERRORS_ABI`, và `decodeRevert` không gỡ lớp `UnexpectedRevertBytes`. Nên một lần hook revert khi báo giá hiện thành "Quote failed: unknown error 0x…", kể cả khi đã dán ABI của hook.
- Tệ hơn: `quote.error` là điều kiện chặn (dòng 87), nên Swap bị vô hiệu. Swap bị vô hiệu nên không có giả lập nào chạy. Không giả lập thì nút "Send anyway" không bao giờ xuất hiện (nó chỉ hiện khi `outcome.kind === 'simulation-failed'`). Do đó bất kỳ hook nào từ chối Quoter làm `msg.sender` (router nằm trong allowlist, hook giới hạn theo người gọi) sẽ không bao giờ giả lập hay swap được. Giao diện còn tự nói rằng Quoter và router là hai người gọi khác nhau. Điều này phá mục tiêu 2 của plan (giải mã revert của hook) ở đường báo giá. Test revert của fork (swap.fork.test.ts:103-123) chỉ đi qua `simulateSwap`, nên lỗ hổng này không được bao phủ.
- Cách sửa: thêm `error UnexpectedRevertBytes(bytes revertData)` và `error NotEnoughLiquidity(bytes32 poolId)` vào `KNOWN_ERRORS_ABI`, và gỡ `UnexpectedRevertBytes` giống như `ExecutionFailed`. Cho phép khi báo giá lỗi vẫn có "Simulate swap" với giới hạn do người dùng nhập, hoặc ít nhất cho người dùng chạy giả lập. Thêm một test fork giải mã `Blocked` từ `quoteSingle`.

## Trung bình

### M1. "Send anyway" bỏ qua mọi điều kiện chặn và có thể gửi tham số chưa được kiểm tra hoặc đã cũ
- swap-form.tsx:213-215, 111-115
- Nút chỉ bị vô hiệu bởi `busy`. Sau một lần giả lập thất bại, người dùng có thể đổi số lượng, chế độ, hookData hay slippage rồi bấm nó. Nó bỏ qua giả lập (đúng ý), nhưng cũng bỏ qua danh sách `blockers`: sai chain, hookData không hợp lệ, approve đang chờ, không đủ số dư, thiếu báo giá.
- `buildExecute(v4, request(), …)` chạy trước mọi khối try. Với `limit` là undefined (báo giá đang chờ hoặc lỗi, hoặc slippage không hợp lệ) hay hookData độ dài lẻ, bộ encode ném lỗi. Kết quả là một promise rejection không được xử lý và không có phản hồi trên giao diện, và vì dòng 113 đã xóa `outcome`, nút biến mất. Với dữ liệu hợp lệ nhưng đã cũ, nó gửi chính sự lệch ở H1 mà không giả lập chút nào.
- Cách sửa: áp dụng các điều kiện chặn như nhau trừ kết quả giả lập, hoặc lưu đúng `call` đã giả lập thất bại và chỉ gửi lại chính nó. Chuyển `buildExecute` vào trong try.

### M2. Exact input với native để lại ETH thừa trong router mỗi khi settle ít hơn msg.value
- router.ts:104-117
- SETTLE_ALL trả khoản nợ thực tế từ số dư ETH của router. Với exact input, `value = amountIn` và không có SWEEP nào được thêm. Nếu swap của router settle ít hơn `amountIn`, phần chênh lệch nằm lại trong Universal Router, và ai cũng có thể sweep nó bằng lệnh SWEEP (các bot MEV làm điều này). Điều này xảy ra khi khớp một phần vì chạm giới hạn giá, khá có thể xảy ra với các pool test mỏng của team khi mức slippage rộng hoặc pool đổi sau lần báo giá. Nó cũng xảy ra với hook beforeSwapReturnDelta hành xử khác với router so với Quoter.
- Việc Quoter kiểm tra NotEnoughLiquidity không bảo vệ được trường hợp này, vì báo giá và thực thi là hai bước riêng. Trang này sinh ra để test các hook bất kỳ.
- Cách sửa: thêm `SWEEP(address(0), recipient, 0)` cho mọi swap có đầu vào native, không chỉ exact output. Chi phí vài nghìn gas. Mở rộng test fork để khẳng định `getBalance(universalRouter) === 0n` sau exact in native (swap.fork.test.ts:60-76).

### M3. Lần tra pool đang chạy khi đổi chain bị áp vào chain mới
- pool-picker.tsx:35-45, 47-67; App.tsx:14-17, 22
- `load()` giữ lại `chainId` và `client`. Việc quét log Initialize có thể mất vài phút. Nếu người dùng đổi chain trong lúc đó, `changeChain` xóa `pool`, nhưng lệnh gọi cũ sau đó vẫn chạy `onSelect(...)` với key và metadata token (symbol, decimals) của chain cũ. App sau đó đọc trạng thái pool và đề nghị swap trên chain mới.
- Với hook hoặc token deploy bằng CREATE2 tại cùng địa chỉ trên nhiều chain, người dùng có thể swap trên chain họ không định chọn, có khi với số thập phân sai. Panel pool không bao giờ nêu tên chain.
- Cách sửa: gắn mỗi lần load với một request id và chainId, và bỏ kết quả nếu một trong hai đã đổi. Hoặc truyền một AbortSignal vào việc quét và hủy khi đổi chain. Hiện tên chain trong panel pool.

### M4. Khung kết quả gắn nhãn biến động số dư theo chiều hiện tại, không phải chiều đã swap
- swap-form.tsx:230; tx-result.tsx:28, 67-75
- `deltaIn`/`deltaOut` được tính theo chiều lúc swap được gửi. `TxResult` được render với `zeroForOne` hiện tại. Đổi ô chọn Direction sau một swap sẽ hoán đổi ký hiệu và số thập phân trên các dòng "Your balance change" và cảnh báo khớp thiếu, nên các con số được định dạng với sai token. Trong một công cụ sinh ra để làm hành vi của hook nhìn thấy được, điều này báo cáo sai những gì đã xảy ra.
- Cách sửa: lưu `zeroForOne`, `mode` và thông tin token vào outcome `mined` và render từ đó.

### M5. Approve đang chờ không chặn swap trong lúc tải hoặc sau khi lỗi
- swap-form.tsx:76, 89; use-approvals.ts:9-13
- `approvals.data?.length && …` là falsy khi query đang tải (nó tải lại mỗi khi `maxIn` đổi, tức mỗi lần làm mới báo giá 15 giây với exact output) và khi nó lỗi. `approvals.error` không bao giờ được hiện. Giả lập bắt được việc thiếu allowance nên không có tiền nào gặp rủi ro. Nhưng người dùng thấy một revert giả lập kiểu Permit2/STF thay vì các nút approve.
- Cách sửa: chặn khi `approvals.isPending || approvals.error` với đầu vào ERC20, và hiện lỗi.

### M6. Approve ERC20 thất bại với các token từ chối đổi allowance khác không (USDT trên Ethereum)
- approvals.ts:32-37
- Nếu allowance hiện có cho Permit2 khác không nhưng nhỏ hơn `amount` (ví dụ một approve hữu hạn do dApp khác đặt), `approve(permit2, maxUint256)` revert trên các token kiểu USDT. Bước đó khi ấy nằm yên ở trạng thái chờ mà không có giải thích.
- Cách sửa: khi `0 < erc20Allowance < amount`, thêm bước `approve(permit2, 0)` trước, hoặc giả lập approve và hiện revert.

## Thấp

- L1. swap-form.tsx:102-103: trạng thái receipt của approve bị bỏ qua. Approve bị revert không có thông báo nào, và bước đó cứ nằm yên.
- L2. swap-form.tsx:138-156, result.ts:55: nếu `getTransaction` thất bại (nó nằm ngoài try trong `revertDataOfTx`) hoặc `userDelta` ném lỗi, outcome trở thành `send-failed`. Receipt, trạng thái và hash của một giao dịch đã mined khi đó biến mất khỏi giao diện. Hãy giữ outcome `mined` và gắn lỗi giải mã riêng.
- L3. tx-result.tsx:71-75: cảnh báo khớp thiếu nói router bản gốc "does not revert on exact-output underfills". Nhưng router.ts:100 encode `TAKE_ALL(currencyOut, amount)` với min bằng lượng yêu cầu, nên khớp thiếu đã revert với `V4TooLittleReceived` rồi. Cảnh báo vô hại nhưng sai. Nhận định của phase-04 về khớp thiếu cũng sai.
- L4. swap-form.tsx:17: `FORCE_SEND_GAS = 1.5M` có thể hết gas với các hook nặng. Revert được ghi lại khi đó là hết gas chứ không phải lỗi của chính hook. Cân nhắc `estimateGas` với state override, hoặc cho người dùng sửa giới hạn gas.
- L5. pool-key.ts:110-140: việc quét chia đôi đoạn khi gặp bất kỳ lỗi nào (kể cả giới hạn tốc độ) và không bao giờ tăng lại. Trên các chain có lịch sử dài, hoặc với `poolManagerDeployBlock = 0n` (Unichain, Robinhood), điều này có thể thành hàng chục nghìn yêu cầu. Không có cách nào hủy nó (xem M3).
- L6. scripts/fork.sh:39: `FORK_RPC_URL` được truyền trong argv, nên người dùng cục bộ đọc được bằng `ps` trong lúc test chạy. Khi anvil không khởi động được hoặc mất kết nối fork, nó có thể ghi URL vào test-fork/cache/anvil.log (được git bỏ qua nhưng vẫn nằm trên đĩa). Dòng 13 giữ nguyên dấu nháy bao quanh, nên `FORK_RPC_URL="…"` làm hỏng fork, và việc đó ghi URL vào log. Các dòng 49-54 vẫn tiếp tục sang vitest dù anvil chưa bao giờ sẵn sàng. Các dòng 23-27 giết bất kỳ PID nào có trong file, có thể là một PID đã được tái sử dụng. Cách giảm thiểu: bỏ dấu nháy; báo lỗi nếu chưa sẵn sàng; kiểm tra PID đúng là anvil (`ps -p … -o comm=`) trước khi giết; làm mờ log (dùng `sed` xóa URL) hoặc xóa nó khi thành công.
- L7. wagmi.ts:9-18 và .env.example: giá trị `VITE_RPC_<id>` được biên dịch vào bundle phía client. Câu ví dụ "e.g. a private RPC" mời người dùng đặt vào đó một RPC có access token. Ghi chú trong .env.example rằng chúng là công khai sau khi build.
- L8. swap-form.tsx:71-75: số dư chỉ được lấy khi mount và sau một swap, nên bị cũ sau các lần chuyển khoản từ bên ngoài. Kiểm tra số dư native bỏ qua gas.

## Đã xác minh là ổn
- Làm tròn của `applySlippage` (router.ts:121-124); giá trị exact-in và SETTLE_ALL max / TAKE_ALL min của exact-out (router.ts:89-101); `value` (router.ts:117).
- Kiểm tra `p2Expiration <= now` của Permit2 thận trọng hơn `block.timestamp > expiration` của Permit2. Allowance maxUint160 không bị Permit2 trừ đi.
- Tra PoolId: cả đường PositionManager và đường log đều được hash lại so với PoolId đầu vào (pool-key.ts:85, 90). Log được lọc theo địa chỉ PoolManager và id đã đánh chỉ mục.
- Sai chain: `writeContract({ chain: v4.chain })` khiến viem kiểm tra chain, nên một ví bị đổi giữa chừng sẽ ném lỗi thay vì gửi sai chain.
- FORK_RPC_URL không có tiền tố VITE_ nên Vite không phơi nó ra. `server.fs.deny` của Vite mặc định bao phủ `.env*`.

## Hành động đề xuất (theo thứ tự)
1. H1: gắn báo giá với dữ liệu nhập của nó và từ chối dựng yêu cầu từ báo giá của dữ liệu khác.
2. M1: đặt "Send anyway" sau cùng các điều kiện chặn, hoặc chỉ gửi lại đúng lệnh đã giả lập.
3. M2: SWEEP sau mọi swap có đầu vào native.
4. H2: giải mã `UnexpectedRevertBytes` / `NotEnoughLiquidity`, và cho phép giả lập khi Quoter revert.
5. M3, M4: sửa các lỗi stale closure ở picker và khung kết quả.
6. M5, M6, rồi các mục Thấp.

## Việc tiếp theo cho plan
Các yêu cầu của phase-04 đã được triển khai, trừ nhận định về "khớp thiếu" (L3). Các tiêu chí fork của phase-06 có vẻ đã được bao phủ, nhưng chưa có test giải mã revert của Quoter (H2) và chưa có kiểm tra số dư router bằng 0 sau exact-in native (M2).

## Câu hỏi chưa giải quyết
- "Send anyway" nên gửi lại đúng lệnh đã giả lập (an toàn hơn) hay trạng thái hiện tại của form?
- Khi Quoter revert, có nên cho người dùng nhập giới hạn thủ công để test được các hook giới hạn theo người gọi không?
