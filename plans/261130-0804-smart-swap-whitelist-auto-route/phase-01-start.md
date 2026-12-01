---
phase: 1
title: "Tìm đường và xếp hạng"
status: completed
priority: P1
effort: "1d"
dependencies: []
---

# Phase 1: Tìm đường và xếp hạng

## Goal

Từ một danh sách `PoolRef`, liệt kê mọi đường đi từ token vào tới token ra (tối đa 4 chặng), quote các đường đó với số lần gọi RPC ít nhất có thể, rồi xếp hạng. Phần này chỉ có logic thuần và hook dữ liệu, chưa có giao diện.

## Context

- `src/pools/route.ts`: `resolveRoute` xếp pool thành chặng và nối ETH↔WETH bằng hàm `bridgeable` (hiện chưa export). `quoteRoute` quote xuôi khi exactIn; khi exactOut thì quote ngược và đệm `padBps` cho các lượng trung gian.
- `src/pools/swap.ts`: `quotePool` quote một pool (Quoter cho v4 và v3, công thức từ reserves cho v2); `readPoolStateFor` đọc state của mọi version.
- `src/hooks/use-route-quote.ts`: mẫu dùng react-query với debounce và `inputsKey` để không áp quote cũ vào input mới.

## Files to Create / Modify

- Create: `src/pools/auto-route.ts`
- Create: `src/pools/auto-route.test.ts`
- Create: `src/hooks/use-auto-routes.ts`
- Modify: `src/pools/route.ts` (export `bridgeable`; thêm tham số `cache` tuỳ chọn vào `quoteRoute`)

## Tasks & Steps

1. **Export `bridgeable`** từ `route.ts` để `auto-route.ts` dùng lại đúng quy tắc nối ETH/WETH, không chép lại.
2. **`findPaths(pools, v4, tokenIn, tokenOut, { maxHops = 4 })`** trả về `{ pools: PoolRef[]; start: Address }[]`:
   - DFS từ `tokenIn`. Mỗi bước được đi qua một pool chưa dùng trong đường hiện tại, nếu pool đó có token bằng token hiện tại, hoặc là twin ETH/WETH của nó (chỉ từ chặng thứ hai trở đi, đúng như `resolveRoute`).
   - Không đi lại token đã đi qua (tránh vòng). Kết thúc khi token ra bằng `tokenOut`.
   - <!-- Updated: Validation Session 1 - gộp ETH/WETH ở hai đầu -->Ở hai đầu, ETH và twin wrapped của nó được coi là cùng một token: DFS chạy từ cả `tokenIn` lẫn twin của nó, và chấp nhận đường kết thúc ở `tokenOut` hoặc twin của nó. Mỗi đường trả về kèm `start` (token thực sự mở đầu), để `resolveRoute(path, v4, start)` dựng đúng chặng.
   - Sắp kết quả theo số chặng tăng dần, giữ thứ tự ổn định.
   - Có giới hạn cứng `MAX_ENUMERATED_PATHS` (ví dụ 2000). Khi chạm giới hạn thì dừng DFS và trả cờ `truncated`, để whitelist dày không làm treo tab.
   - Mọi đường trả về phải qua được `resolveRoute(path, v4, tokenIn)`. Unit test kiểm tra điều này.
3. **`spotOutPerIn(state, ref, zeroForOne)`**: tỉ giá spot đã trừ phí LP, tính từ state đọc được (reserves cho v2, `sqrtPriceX96` cho v3/v4). Pool v4 dynamic fee coi như phí 0 khi lọc trước. Hàm chỉ dùng để chọn đường nào đáng quote, không dùng để hiện giá.
4. **`preselect(paths, spot, maxQuoted = 50)`** <!-- Updated: Validation Session 1 - giữ 50 -->: nếu số đường ≤ `maxQuoted` thì giữ hết. Nếu nhiều hơn thì giữ `maxQuoted` đường có tích tỉ giá spot cao nhất. Pool chưa khởi tạo hoặc pool rỗng bị loại ngay.
5. **Quote dùng chung đoạn trùng:** thêm `cache?: Map<string, Promise<bigint>>` vào `RouteQuoteArgs` của `quoteRoute`, với key là `${version}:${id}:${zeroForOne}:${mode}:${amount}:${hookData}`. Khi exactIn, các đường có chung đoạn đầu sẽ tự trúng cache. Khi exactOut thì đoạn cuối trúng cache. Hành vi khi không truyền `cache` giữ nguyên, để trang Swap cũ không đổi.
6. **`rankRoutes(results, mode)`**: mỗi kết quả là `{ hops, amounts }` hoặc `{ hops, error }`. Sắp theo `amounts[n]` giảm dần (exactIn) hoặc `amounts[0]` tăng dần (exactOut). Khi bằng nhau thì đường ít chặng hơn đứng trước. Đường lỗi xếp cuối. Mỗi đường kèm `diffBps` so với đường tốt nhất.
7. **`useAutoRoutes(chainId, pools, { tokenIn, tokenOut, mode, amount, hookDataOf })`**: đọc state mọi pool trong whitelist bằng một lần multicall nếu có thể (nếu không thì dùng `readPoolStateFor` song song), rồi tìm đường, lọc trước, quote tất cả với một `cache` chung, và xếp hạng. Có debounce 400 ms và `inputsKey` giống `useRouteQuote`, **không** đặt `refetchInterval`. Trả về `{ ranked, quotedCount, totalPaths, truncated }`.

## Todo

- [x] Export `bridgeable` từ `route.ts`
- [x] Viết `findPaths` có giới hạn liệt kê
- [x] Viết `spotOutPerIn` và `preselect`
- [x] Thêm `cache` tuỳ chọn vào `quoteRoute`
- [x] Viết `rankRoutes`
- [x] Viết hook `useAutoRoutes`
- [x] Unit test `auto-route.test.ts` pass

## Verification

- `npx vitest run src/pools/auto-route.test.ts`, gồm các ca:
  - Một đường duy nhất qua 1 pool; hai đường song song A→B (v2 và v3); đường 3 và 4 chặng; không có đường 5 chặng.
  - Không lặp pool, không quay lại token cũ; nối WETH→ETH ở chặng giữa; không nối ở chặng đầu.
  - Mọi đường `findPaths` trả về đều qua được `resolveRoute`.
  - Chọn WETH làm token vào vẫn tìm được đường bắt đầu từ pool v4 ETH, và ngược lại; chọn USDC→WETH vẫn tìm được đường kết thúc ở ETH.
  - `preselect` giữ đúng top K theo tỉ giá spot và loại pool rỗng.
  - `rankRoutes` đúng thứ tự cho exactIn, exactOut, kết quả bằng nhau và đường lỗi.
  - Cache: hai đường chung chặng đầu chỉ gọi quote cho chặng đó một lần (dùng `quotePool` giả lập qua `vi.mock`).
- `npm run typecheck`. `npx vitest run src/pools/route.test.ts` vẫn pass mà không phải sửa test.

## Risks

- Whitelist dày (nhiều pool cùng cặp token) làm số đường tăng theo cấp số nhân. Giới hạn liệt kê và `preselect` chặn được chuyện treo tab, nhưng có thể bỏ sót đường tốt nhất. Bảng xếp hạng phải hiện "đã quote X/Y".
- Tỉ giá spot bỏ qua price impact. Với lệnh lớn, đường bị loại ở bước lọc trước có thể lại tốt hơn. Rủi ro này đã được chấp nhận khi chốt phạm vi.
