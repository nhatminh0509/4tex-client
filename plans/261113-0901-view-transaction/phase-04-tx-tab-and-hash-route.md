---
phase: 4
title: "Tab Transaction và hash route"
status: completed
priority: P1
effort: "1d"
dependencies: [1, 2, 3]
---

# Phase 4: Tab Transaction và hash route

## Goal

Thêm tab Transaction cạnh tab Swap. URL `#/tx/<hash>?chain=<id>` mở thẳng một tx. Trang hiển thị tổng quan, input, các lệnh router, event, transfer, revert và trace. Mỗi địa chỉ chưa decode được có ô để dán ABI và decode lại ngay.

## Files to Create / Modify

- Create: `src/lib/hash-route.ts`: `parseRoute(location.hash)` → `{ view: 'swap' } | { view: 'tx', hash?, chainId? }`, kèm `useHashRoute()` lắng nghe `hashchange` và `navigate(route)`. Hash rỗng thì là `swap`, giữ nguyên hành vi hiện tại.
- Modify: `src/App.tsx`: render tab theo route. Khi route có `chain` thì đồng bộ `chainId` (đổi chain trong select thì cập nhật `?chain=`).
- Modify: `src/components/wallet-bar.tsx`: thêm cụm tab "Swap | Transaction" dạng link `#/` và `#/tx`, có `aria-current`.
- Create: `src/components/tx-view/tx-view.tsx`: ô nhập hash, nút "View", các trạng thái loading/lỗi/không tìm thấy/pending, và link ra explorer gốc nếu chain có.
- Create: `src/components/tx-view/tx-overview.tsx`: status, block, time, from, to, value, gas used/limit, effective gas price, fee, nonce, type.
- Create: `src/components/tx-view/decoded-call.tsx`: tên hàm cùng bảng tham số (address có nút copy, `bigint` hiện nguyên số, `bytes` dài thì rút gọn và mở rộng được), badge nguồn ABI (user / built-in / Sourcify / Blockscout / Etherscan / guessed / none), và lồng thêm các lệnh router khi `to` là Universal Router.
- Create: `src/components/tx-view/event-list.tsx`, `transfer-list.tsx` và `call-trace.tsx` (cây có thể mở/đóng, mặc định mở tới độ sâu 2, node revert tô màu `tag-danger`). Khi trace là `unsupported` thì hiện ghi chú "Call trace not available on this RPC".
- Create: `src/components/tx-view/abi-input.tsx`: dùng chung cho mỗi địa chỉ chưa có ABI (hoặc chỉ có `guessed`). Gồm textarea và nút Save, lưu qua `abi-store` rồi xóa cache `resolveAbi` cho địa chỉ đó và decode lại. Có thêm nút "Remove" khi ABI đến từ người dùng.
- Create: `src/hooks/use-tx-details.ts`: chạy `loadTx` → `decodeTx` → `fetchCallTrace`/`decodeTrace` bằng `@tanstack/react-query` (khóa `['tx', chainId, hash, abiVersion]`), dùng `usePublicClient({ chainId })` của wagmi để giữ override `VITE_RPC_*`.
- Modify: `src/components/swap-history.tsx` và `src/components/tx-result.tsx`: bấm vào hash thì mở `#/tx/<hash>?chain=<id>` ngay trong app; cạnh hash có icon `Icon.external` mở explorer bên ngoài (nếu chain có). <!-- Updated: Validation Session 1 - hash mở trong app, icon mở explorer -->
- Trace chỉ tải khi người dùng bấm "Load trace". Nếu trong phiên đã biết RPC của chain không hỗ trợ thì không hiện nút mà hiện ngay ghi chú. <!-- Updated: Validation Session 1 - trace tải khi bấm -->
- Modify: `src/styles.css`: thêm style cho tab, cây trace và bảng tham số theo token có sẵn, không thêm màu mới.
- Create test: `src/lib/hash-route.test.ts`.

## Tasks & Steps

1. Viết `hash-route.ts` kèm test parse (hash rỗng, `#/tx`, `#/tx/0x…`, `?chain=8453`, chain không có trong `V4_CHAINS` thì bỏ qua).
2. Gắn tab vào `App.tsx` và `wallet-bar.tsx`, kiểm tra tab Swap không đổi hành vi.
3. Viết `use-tx-details.ts` cùng các component. Phần cơ bản hiện ngay. Trace là query riêng với `enabled` chỉ bật sau khi bấm "Load trace", có spinner riêng.
4. Viết `abi-input.tsx`: lưu xong thì decode lại mà không tải lại trang. Tải lại trang thì ABI vẫn còn.
5. Đổi link hash trong lịch sử swap và khung kết quả swap sang mở trong app, kèm icon mở explorer bên ngoài.
6. Kiểm tra bằng built-in browser: một tx swap thật trên Base, tx revert, hash sai, hash không tồn tại, màn hình mobile 375px không bị cuộn ngang.

## Verification

- `npm test`, `npm run typecheck`, `npm run build`.
- Tiêu chí chấp nhận 1–8 kiểm tra bằng tay trên UI (dev server và built-in browser), có chụp màn hình làm bằng chứng.

## Risks

- `App.tsx` đang quản lý `chainId` bằng state. Route chỉ ghi đè state khi có `?chain=`, nên tab Swap không bị ảnh hưởng.
- Tham số `bytes` hoặc mảng rất lớn: rút gọn và mở rộng khi bấm.

## Todo

- [x] `hash-route.ts` cùng test
- [x] Tab Swap | Transaction trong `App.tsx`/`wallet-bar.tsx`
- [x] `use-tx-details.ts` (trace tải khi bấm)
- [x] Các component trong `tx-view/` (overview, call, events, transfers, trace)
- [x] `abi-input.tsx` (lưu, xóa, decode lại ngay)
- [x] Đổi link hash trong lịch sử swap và khung kết quả
- [x] Kiểm tra trên built-in browser, cả màn hình mobile; build qua
