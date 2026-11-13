# Review code: swap Uniswap v2/v3 vào đúng một pool

Ngày: 2026-11-13. Nhánh `feat/v4-single-pool-swap-page`, cây làm việc chưa commit. Plan: `plans/261113-0431-v2-v3-single-pool-swaps/`.

## Phạm vi
- Mới: `src/pools/{pool-ref,swap}.ts`, `src/v2/*`, `src/v3/*`, `src/router/commands.ts`, `tests/fork/v2-v3*.ts`, `test-fork/src/FakeV3Pool.sol`
- Đã sửa: `src/v4/{chains,router,execute,errors,quote}.ts`, `src/components/*`, `src/hooks/use-quote.ts`, `src/lib/recent-pools.ts`, `src/App.tsx`, `tests/fork/setup-fork.ts`
- Các kiểm tra đã chạy: `vitest` 40/40 qua, `tsc --noEmit` sạch. Dự án chưa có cấu hình ESLint nên không chạy lint. Test fork không được chạy lại; kết quả 15/15 của bên điều phối được chấp nhận như đã báo.
- Kiểm tra thêm trên các chain thật:
  - So sánh bytecode Universal Router bản gốc đã deploy trên mọi chain v2/v3 với các factory và wrappedNative đã cấu hình. Router lưu các giá trị này dạng immutable, nằm trực tiếp trong bytecode.
  - Kiểm tra init code hash của pair v2 bằng `allPairs(0)` trên cả 16 chain v2.
  - Kiểm tra `QuoterV2.factory()` và `WETH9()` trên cả 20 chain v3.
  - Chạy so sánh từng byte giữa `encodeV4Swap` cũ và mới trên 16 trường hợp.

## Đánh giá chung
Các chuỗi lệnh, cách xử lý value, wrap/unwrap native, approve Permit2, dấu của event Swap và toán v2 đều đúng. Encode v4 giống hệt từng byte. Có một lỗi thật: bảng chain trên Sepolia không khớp với thứ router thực sự dùng. Phần còn lại là các mục mức độ thấp.

## Lỗi nghiêm trọng
Không có.

## Ưu tiên cao

### H1. Factory v2 trên Sepolia khác với factory mà router dùng, nên swap đi vào một pair khác
- `src/v4/chains.ts` (mục sepolia) đặt `v2Factory: '0xF62c03E08ada871A0bEb309762E260a7a6a880E6'`. Đây là factory trong tài liệu, và `detectPool` (`src/pools/pool-ref.ts:93-95`) kiểm tra các pair được dán theo nó.
- Router bản gốc trên Sepolia (`0x3A9D48AB…F98b`) có `0xB7f907f7A9eBC822a80BD25E224be42Ce0A698A0` được nướng sẵn làm factory v2 của nó. Mình xác nhận điều này từ bytecode on-chain, và nó khớp với `script/deployParameters/DeploySepolia.s.sol` ở upstream. `0xF62c03…` không xuất hiện trong mã router. Cả hai factory đều đang hoạt động (18667 và 1091 pair).
- Điều gì sai: người dùng dán một pair v2 từ `0xF62c03…`. Giao diện hiện reserve và báo giá của pair đó. Router sau đó tính địa chỉ pair từ `0xB7f907…`:
  - Nếu factory đó có pair cho cùng cặp token, swap được thực thi ở đó. Đó là một pool khác với giá khác, phá vỡ cam kết của ứng dụng rằng mọi swap đi vào đúng pool này.
  - `poolSwapEvents` lọc theo `ref.id` (`src/pools/swap.ts:113`), nên khung kết quả không hiện event Swap nào cho một swap vốn thành công.
  - Nếu `0xB7f907…` không có pair đó, lệnh gọi revert ở bước giả lập.
- Mức thiệt hại bị giới hạn bởi giới hạn slippage lấy từ báo giá của pool sai. Chỉ không giới hạn nếu người dùng nhập tay mức tối thiểu bằng 0.
- Mọi chain khác đều khớp: factory v2 và v3 có trong bytecode router, hash pair chuẩn khớp trên cả 16 chain v2, và factory của mọi QuoterV2 đều khớp.
- Các hướng sửa (xung đột với quyết định "chỉ factory chính thức" của người dùng, nên người dùng phải chọn):
  - (a) Đặt `v2Factory` của Sepolia thành `0xB7f907f7…`, factory mà router dùng.
  - (b) Bỏ v2 trên Sepolia.
- Dù chọn cách nào cũng phải cập nhật danh sách ghim trong `src/v4/chains.test.ts`. Nên thêm ghi chú hoặc script được commit để kiểm tra các factory đã cấu hình có xuất hiện trong bytecode router. Chỉ dựa vào bảng trong tài liệu đã được chứng minh là không đủ.

## Ưu tiên trung bình

### M1. `wrappedNative` của Tempo là contract giữ chỗ UnsupportedProtocol của router, không phải token
- `src/v4/chains.ts` (tempo) đặt `wrappedNative: '0xBbBcC62853a5fA27b93d6Bab3E6F7ce841E25Df2'`. `DeployTempo.s.sol` ở upstream có `weth9: UNSUPPORTED_PROTOCOL` với `unsupported = 0xBbBcC628…`, nên `PositionManager.WETH9()` trả về contract giữ chỗ.
- Hiện chưa gây hại: `nativeWrap: false` khiến `canUseNative` trả về false, và không pool nào có thể chứa địa chỉ đó.
- Tuy nhiên chú thích kiểu của `V4Contracts` ("Token the Universal Router wraps native currency into") là sai với Tempo. Celo cũng tương tự: QuoterV2.WETH9() trả về địa chỉ không ở đó.
- Cách sửa: chú thích mục Tempo, hoặc để `wrappedNative` là tùy chọn khi `nativeWrap === false`, để về sau không ai bỏ cờ `nativeWrap` vì tin vào giá trị này.

### M2. Test fork không bao phủ v2 trả bằng native hay v3 exact input nhận native
- `tests/fork/v2-v3.fork.test.ts` bao phủ:
  - v3: ETH→USDC exactIn và exactOut (trả bằng native), USDC→ETH exactOut (nhận native)
  - v2: WETH exactIn qua Permit2, USDC→ETH exactOut (nhận native)
- Chưa bao phủ:
  - v2 với `payerIsUser=false` (trả bằng native, exactIn và exactOut). Đường này là mới; exact output của v2 trong router trả từ số dư của chính nó.
  - Trường hợp nhận native mà mức unwrap tối thiểu là `limit` đã điều chỉnh slippage chứ không phải lượng chính xác (exactIn với receiveNative, cả hai version).
- Đọc code thấy các đường này đúng (`src/pools/swap.ts:90-105`), nhưng mục tiêu 2 của plan khẳng định cả hai chiều. Nên thêm 2 test fork.

## Ưu tiên thấp
- L1. `src/App.tsx:35-36`: phần giới thiệu vẫn ghi "Swap on one exact v4 pool… Pick a pool by ID or key". Cần nhắc đến việc dán địa chỉ pool v2/v3.
- L2. `notSwappable` trong `src/components/pool-state.tsx` trùng với `isSwappable` (`src/pools/swap.ts:30`). Dùng `!isSwappable(state)`.
- L3. `src/lib/recent-pools.ts`:
  - Khóa lưu trữ vẫn là `v4-recent-pools:*`, và các mục v2/v3 không có `key`. Quay lại bản build trước sẽ khiến `poolIdOf(p.key)` ném lỗi trên các mục đó; chỉ là vấn đề khi rollback.
  - Các mục cũ vẫn tải đúng: bộ lọc giữ các mục chỉ có `key`, `recentPoolId` loại trùng chúng nhất quán với các mục v4 mới (cả hai đều dùng `JSON.stringify(key)`), và `load(p)` chuyển `key` sang `fromKey`.
- L4. Đã có từ trước, không phải hồi quy, nêu ra vì nó ảnh hưởng đến giới hạn dùng cho sai phía: `src/components/swap-form.tsx:104` phân tích lại `manualLimitText` sau khi đổi chế độ hoặc đổi chiều. Giá trị "maximum sent" nhập cho exactOut sẽ trở thành "minimum received" với số thập phân của token khác. Chỉ áp dụng khi báo giá thất bại. Lỗi này đã có ở bản v4; với v2/v3 chỉ đáng kể khi QuoterV2 hoặc thanh khoản v2 báo lỗi. Nên xóa `manualLimitText` trong `flip`/`edit` khi chế độ đổi.

## Đã xác minh là đúng (các điều đã kiểm tra, không phải để lấp chỗ)
- **Value và WRAP:** `value > 0` chỉ khi `payNative`, và khi đó `WRAP_ETH(ADDRESS_THIS, maxIn)` luôn là lệnh đầu tiên, với value bằng lượng được wrap (`swap.ts:99,105`). `payNative` yêu cầu v2/v3, `nativeWrap !== false`, và token đầu vào phía pool bằng wrappedNative (`swap.ts:124-126`). Đường v4 không bao giờ đặt nó.
- **Số dư của router:**
  - Trả bằng native: `payerIsUser=false`, sau đó `UNWRAP_WETH(MSG_SENDER, 0)` trả lại phần dư của exactOut hoặc exactIn v3 khớp một phần.
  - Nhận native: người nhận là `ADDRESS_THIS`, sau đó `UNWRAP_WETH(MSG_SENDER, minOut)`; với exactOut thì `minOut` là lượng yêu cầu. Phần giao thừa của exactOut v2 được unwrap hết.
  - Cả hai phía native bị từ chối.
- **Nối giao diện:**
  - `currencyIn` bằng không khi trả bằng native, nên số dư dùng `getBalance`, approve trả về `[]`, và điều kiện chặn số dư so với `maxIn`, bằng giá trị wrapped.
  - Khi `useNative` là false, WETH của pool đi qua Permit2 với `payerIsUser=true`.
  - Một state `useNative` duy nhất không thể tạo ra tổ hợp trả/nhận lệch nhau, vì chỉ một phía có thể là WETH.
  - Báo giá được khóa theo `version|id|zeroForOne|mode|amount` và lọc theo dữ liệu nhập hiện tại (`use-quote.ts:45`). Bật tắt native không đổi số lượng hay số thập phân trên mọi chain cho phép nó (đều là 18/18).
- **Cổng factory:** một contract giả chỉ qua được nếu `getPool(t0,t1,fee)` / `getPair(t0,t1)` trả về chính địa chỉ của nó. CREATE2 khiến điều đó không thể với contract không thuộc factory. So sánh trên địa chỉ đã checksum. Kết quả bằng không hoặc không khớp đều bị từ chối. Multicall3 có trên cả 22 chain.
- **Báo giá:**
  - `getAmountOut`/`getAmountIn` của v2 khớp UniswapV2Library, gồm cả phần +1 và các điều kiện chặn reserve.
  - Thứ tự trường struct của QuoterV2 v3 đúng. Exact output revert khi khớp một phần, và exact output của router cũng vậy (`V3InvalidAmountOut`).
- **Event Swap:** v3 đảo dấu tính từ phía pool; v2 dùng `out - in`. Cả hai khớp quy ước phía người swap của v4, và các test fork khẳng định điều đó.
- **Hồi quy v4:**
  - `encodeV4Swap` cũ ở HEAD và bản mới cho đầu ra giống hệt từng byte: 16 trường hợp gồm native/ERC20, hai chiều, hai chế độ, có và không có hookData.
  - Các file test fork v4 không đổi; `setup-fork.ts` chỉ được tái cấu trúc.
  - Tiền tệ, số dư và biến động trong form swap của v4 trỏ tới cùng các địa chỉ như trước.
- **Chain:** `nativeWrap=false` được đặt đúng trên Celo (42220) và Tempo (4217). wrappedNative xuất hiện trong bytecode router trên mọi chain v2/v3.

## Hành động đề xuất
1. H1: sửa factory v2 của Sepolia (hoặc bỏ v2 trên Sepolia) khi người dùng quyết định, và cập nhật `chains.test.ts`.
2. M2: thêm test fork cho v2 trả bằng native (exactIn và exactOut) và exactIn nhận native.
3. M1: chú thích hoặc nới lỏng `wrappedNative` trên Tempo và Celo.
4. L1–L4 khi thuận tiện.

## Số liệu
- Unit test: 40/40. Typecheck: sạch. Lint: chưa cấu hình. Fork: 15/15 theo bên điều phối (không chạy lại).

## Câu hỏi chưa giải quyết
- H1 cần người dùng quyết định: dùng factory v2 của router trên Sepolia `0xB7f907…` (không có trong tài liệu), hay bỏ v2 trên Sepolia?
