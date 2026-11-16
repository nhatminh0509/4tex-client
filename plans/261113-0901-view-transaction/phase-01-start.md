---
phase: 1
title: "Store ABI và các nguồn ABI"
status: completed
priority: P1
effort: "1d"
dependencies: []
---

# Phase 1: Store ABI và các nguồn ABI

## Goal

Với một `(chainId, address)` bất kỳ, trả về ABI tốt nhất đang có cùng nguồn của nó, tự đi qua proxy. Phase này cũng thêm cách tra chữ ký theo selector cho trường hợp không có ABI.

## Files to Create / Modify

- Create: `src/lib/abi-store.ts`: store ABI người dùng dán, khóa `abi:<chainId>:<address>`. Khi chưa có khóa mới thì đọc khóa cũ `v4-hook-abi:<chainId>:<address>`. Chuyển `parseHookAbi` sang đây với tên `parseAbiText`.
- Delete: `src/lib/hook-abi-store.ts` (sau khi `swap-form.tsx` đã chuyển sang store mới).
- Modify: `src/components/swap-form.tsx`: chỉ đổi import và tên hàm, hành vi giữ nguyên.
- Create: `src/explorer/abi-sources.ts`: `fromSourcify`, `fromBlockscout`, `fromEtherscan`. Mỗi hàm trả `{ abi, implementations? } | undefined`; lỗi mạng hoặc 4xx cũng trả `undefined`, có timeout 8s và hủy được bằng `AbortSignal`.
- Create: `src/explorer/builtin-abis.ts`: gom ABI có sẵn theo địa chỉ của chain (PoolManager, PositionManager, StateView, V4Quoter, Universal Router, Permit2) từ `getV4Chain`, cộng `erc20Abi` và `KNOWN_ERRORS_ABI` làm ABI chung.
- Create: `src/explorer/proxy.ts`: đọc các slot implementation của EIP-1967, beacon EIP-1967 (gọi `implementation()`) và ZeppelinOS (`keccak256("org.zeppelinos.proxy.implementation")`). Slot khác 0 thì trả về địa chỉ implementation.
- Create: `src/explorer/resolve-abi.ts`: `resolveAbi(client, chainId, address, { signal })` chạy lần lượt user → built-in → Sourcify → Blockscout → Etherscan, gộp ABI của proxy với ABI implementation (implementation lấy từ `proxyResolution`/`Implementation` của scan, nếu không có thì đọc slot) và cache theo phiên trong `Map`. Kết quả: `{ abi, sources: AbiSource[], implementation? }`.
- Create: `src/explorer/signatures.ts`: `lookupSignatures({ functions, events, errors })` gọi openchain theo lô, dùng 4byte khi openchain lỗi, và cache trong phiên.
- Modify: `src/v4/chains.ts`: thêm trường tùy chọn `blockscoutApi?: string` cho các chain mà bước spike xác nhận được.
- Modify: `.env.example`: thêm `VITE_ETHERSCAN_API_KEY=` kèm cảnh báo key bị đưa vào bundle.
- Create tests: `src/lib/abi-store.test.ts`, `src/explorer/resolve-abi.test.ts`, `src/explorer/proxy.test.ts`, `src/explorer/signatures.test.ts`.

## Tasks & Steps

1. **Spike (điểm chặn của Blockscout):** mở `npm run dev` trong built-in browser rồi chạy `fetch` từ console tới `/api/v2/smart-contracts/<addr>` trên host Blockscout của từng chain trong `V4_CHAINS` (`eth`, `base`, `optimism`, `arbitrum`, `unichain`, `polygon`, `base-sepolia`, `eth-sepolia`, ... theo danh sách chain chính thức của Blockscout). Chỉ ghi `blockscoutApi` cho host trả JSON. Ghi kết quả vào mục "Ghi chú triển khai" của `plan.md`. Nếu không host nào dùng được thì bỏ nguồn Blockscout và báo người dùng; không làm vòng vèo qua proxy.
2. Viết `abi-store.ts` cùng phần chuyển khóa cũ. Test: đọc được khóa cũ, ghi chuỗi rỗng thì xóa khóa, JSON sai thì báo lỗi, artifact dạng `{abi: [...]}` được nhận.
3. Viết ba hàm nguồn trong `abi-sources.ts`, cùng kiểu trả về:
   - Sourcify dùng `fields=abi,proxyResolution`; trả 404 thì là `undefined`.
   - Blockscout v2 `/api/v2/smart-contracts/{addr}` đọc `abi` và `implementations[]`.
   - Etherscan V2 dùng `getsourcecode` (có cả `ABI` lẫn `Implementation`); `ABI === "Contract source code not verified"` thì là `undefined`.
4. Viết `proxy.ts` dùng `getStorageAt`. Test bằng client giả trả về giá trị slot.
5. Viết `resolve-abi.ts`. Thứ tự là cố định; đã tìm được ABI từ user hoặc built-in thì không gọi mạng nữa. ABI người dùng dán **thay thế hoàn toàn**, không gộp với ABI từ scan. <!-- Updated: Validation Session 1 - ABI dán tay thay thế --> Với proxy thì phân giải luôn implementation bằng chính chuỗi đó (sâu tối đa 1 cấp) rồi gộp ABI, bỏ các mục trùng chữ ký. Test bằng các nguồn giả: thứ tự ưu tiên, nguồn bị lỗi thì sang nguồn tiếp theo, gộp ABI proxy với implementation, cache trúng.
6. Viết `signatures.ts`: gom selector rồi gọi một lần cho mỗi tx. Mỗi selector có thể có nhiều ứng viên; trả về toàn bộ và để decoder chọn cái decode được. Test bằng `fetch` giả.

## Verification

- `npm test` (các test mới và test cũ đều qua), `npm run typecheck`.
- Bằng tay trong browser: `resolveAbi` cho Permit2 trên Base trả về nguồn built-in; cho USDC trên Base trả về Sourcify cùng implementation `FiatTokenV2_2`.
- Swap form: ABI hook đã lưu từ trước vẫn hiện trong ô "Hook ABI".

## Risks

- Blockscout bị Cloudflare chặn: đã xử lý ở bước spike, và lỗi chỉ dẫn tới việc bỏ qua nguồn.
- Rate limit của Sourcify/openchain: cache theo phiên và gọi theo lô.
- Implementation của proxy đổi theo thời gian: `resolveAbi` nhận `blockNumber` tùy chọn và đọc slot ở block của tx. Nếu RPC không có state lịch sử thì đọc ở block mới nhất (ghi trong phần giới hạn của README ở phase 5). Implementation lấy từ scan luôn là bản hiện tại.

## Todo

- [x] Spike Blockscout từ trình duyệt, ghi `blockscoutApi` cho các chain dùng được
- [x] `abi-store.ts` cùng phần chuyển khóa cũ, `swap-form.tsx` chuyển sang store mới
- [x] `abi-sources.ts` (Sourcify, Blockscout, Etherscan V2)
- [x] `builtin-abis.ts` và `proxy.ts`
- [x] `resolve-abi.ts` (thứ tự ưu tiên, proxy, cache)
- [x] `signatures.ts` (openchain, dự phòng 4byte)
- [x] `.env.example` thêm `VITE_ETHERSCAN_API_KEY`
- [x] Unit test và typecheck qua
