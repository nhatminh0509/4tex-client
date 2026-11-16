---
phase: 8
title: "Cache 5 phút qua reload và nút Refresh"
status: completed
priority: P2
effort: "0.5d"
dependencies: [4]
---

# Phase 8: Cache 5 phút qua reload và nút Refresh

## Goal

Trang view tx không gọi lại RPC và các nguồn công khai khi không có dữ liệu nào cần realtime: tải lần đầu, giữ 5 phút rồi hết hạn, **giữ cả khi reload trang**, và có nút Refresh. Phạm vi do người dùng yêu cầu ngày 2026-11-16 (cache 5 phút và Refresh), sau đó bổ sung việc lưu qua reload vào storage/IndexedDB.

## Phân loại dữ liệu

- **Không đổi theo thời gian (tx đã mined):** nội dung tx, receipt, log, block, metadata token, ABI, kết quả decode, call trace, lý do revert. Giữ 5 phút.
- **Realtime:** chỉ trạng thái của tx đang pending (poll mỗi 4 giây, không cache) và số block confirmation. Confirmation trước đây poll 15 giây; giờ là một phần của cùng bản chụp (query `latest-block`), tải một lần và làm mới bằng Refresh. Số confirmation tối thiểu là 1 với tx đã mined, kể cả khi block mới nhất trong cache cũ hơn block của tx.
- **Không cache:** tx không tìm thấy, đang pending, hash sai (`txStaleTime` = 0), và mọi query ngoài trang tx (báo giá, pool state, ví).

## Files to Create / Modify

- Modify: `src/explorer/load-tx.ts` (`TX_CACHE_MS`, `txStaleTime`, `confirmationsOf`), `src/hooks/use-tx-details.ts` (`staleTime`/`gcTime` 5 phút, query `latest-block`, `refresh()`, `updatedAt`, `isFetching`), `src/components/tx-view/nested-context.tsx`, `src/components/tx-view/tx-view.tsx` (nút Refresh và giờ "Updated" ở đầu trang, Overview nhận `latestBlock`), `src/explorer/contract-names.ts` (`forgetNames`), `src/styles.css`.
- Create: `src/lib/idb-kv.ts` (kho key-value trên IndexedDB, lưu bằng structured clone nên giữ nguyên BigInt, Map, Date), `src/lib/query-persist.ts` (`isPersistable`, `saveQueryCache`, `restoreQueryCache`, `startQueryCachePersist`), `src/globals.d.ts`.
- Modify: `src/main.tsx` (khôi phục cache trước lần vẽ đầu, tối đa chờ 1,5 giây), `vite.config.ts` (`__BUILD_ID__`), `src/lib/abi-store.ts` (`getAbiFingerprint`, `useAbiFingerprint`).

## Quyết định thiết kế

- **Lưu bằng IndexedDB, không dùng `localStorage`:** dữ liệu có BigInt, Map và ABI lớn (tx thử khoảng 80 KB); structured clone giữ nguyên kiểu mà không cần tự serialize, và dung lượng không bị giới hạn 5 MB như `localStorage`.
- **Tự viết lớp lưu thay vì thêm thư viện persist:** dùng `dehydrate`/`hydrate` sẵn có của React Query (khoảng 100 dòng, có test), không thêm phụ thuộc.
- **Chỉ lưu một số loại query:** `tx` (chỉ mined), `trace-raw`, `trace`, `latest-block`, `nested-abi`, `nested-signature`. Tên contract đã có cache riêng trong `localStorage` (30 ngày).
- **Hết hạn theo thời điểm tải dữ liệu, không theo lúc lưu:** khôi phục bỏ mọi query có `dataUpdatedAt` quá 5 phút, nên reload không làm "tươi lại" dữ liệu cũ; giờ "Updated" sau reload vẫn là giờ tải ban đầu.
- **Dấu vân tay ABI thay cho bộ đếm trong khóa query:** bộ đếm về 0 sau mỗi lần reload nên bản decode lưu trước đó có thể bị dùng với bộ ABI đã đổi. Dấu vân tay là mã băm nội dung mọi ABI đã lưu (cả khóa cũ `v4-hook-abi:*` và ABI không gắn contract): giống nhau sau reload khi ABI không đổi, và lưu lại cùng nội dung không làm mất cache.
- **`__BUILD_ID__` gắn bản lưu với bản build:** sau khi cập nhật code, dữ liệu do bản cũ lưu (có thể khác hình dạng) không được dùng.
- **Refresh:** xóa cache ABI và chữ ký trong bộ nhớ, quên tên contract đã cache của các địa chỉ trong tx, rồi tải lại tx, block mới nhất, các tra cứu ABI/tên/chữ ký lồng nhau và bản decode của trace. Trace thô của tx đã mined không đổi nên chỉ được thử lại nếu lần trước lỗi.
- **Lỗi lưu không làm hỏng trang:** IndexedDB không có, đầy hoặc chậm thì trang chỉ không được cache qua reload.

## Verification

- `npm test` (145 test, gồm vòng lưu/khôi phục với kho giả lập structured clone, hết hạn, khác build, bản ghi hỏng), `npm run typecheck`, `npm run build`, `npm run build:single`, `npm run test:fork` (17 test) đều qua.
- Trên trình duyệt với swap v4 thật trên Base: tải lần đầu xong thì IndexedDB có bản ghi (`tx`, `latest-block`, khoảng 80 KB); reload thì trang hiện ngay với cùng giờ "Updated" và cùng số confirmation, không có request nào tới RPC hay Sourcify; bấm Refresh thì nút bị khoá trong lúc tải, có 5 request RPC và 3 request Sourcify, giờ "Updated" đổi; lùi thời điểm của bản lưu 6 phút rồi reload thì bản lưu bị bỏ và trang tải lại từ nguồn; thêm một ABI giữa hai lần reload thì bản decode cũ không được dùng và log hiện theo ABI mới ("Your ABI").

## Risks

- Dữ liệu cache nằm trong trình duyệt của người dùng (IndexedDB), gồm nội dung tx công khai và ABI; không chứa khóa hay dữ liệu cá nhân.
- Một tx ở block rất mới có thể bị reorg trong vòng 5 phút; Refresh tải lại ngay khi cần.

## Todo

- [x] Phân loại dữ liệu realtime; cache 5 phút cho tx đã mined, chỉ poll tx pending
- [x] Confirmation lấy cùng bản chụp, không poll
- [x] Nút Refresh và giờ "Updated"
- [x] Lưu cache vào IndexedDB, khôi phục trước lần vẽ đầu, hết hạn 5 phút
- [x] Dấu vân tay ABI và mã build trong khóa/bản lưu
- [x] Test, kiểm tra reload trên trình duyệt, README
