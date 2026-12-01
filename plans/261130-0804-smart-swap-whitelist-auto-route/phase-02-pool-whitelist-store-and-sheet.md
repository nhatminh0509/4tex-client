---
phase: 2
title: "Store whitelist và tab Google Sheet"
status: completed
priority: P1
effort: "1d"
dependencies: []
---

# Phase 2: Store whitelist và tab Google Sheet

## Goal

Mỗi chain có một whitelist pool. Mỗi pool là local (localStorage) hoặc global (tab `pool_whitelist` trong Google Sheet dùng chung), kèm `hookData` mặc định, và có metadata đủ để dựng `PoolRef` mà không phải gọi `detectPool` mỗi lần mở trang.

## Context

- `src/lib/address-book.ts` và `src/lib/address-book-sheet.ts`: mẫu local/global. Đọc sheet mỗi `SYNC_MS` và khi trang được mở lại. Mỗi lần ghi đều hỏi token qua `requestSheetToken`. Sheet trả về toàn bộ dữ liệu sau khi ghi, dữ liệu đó thay bản sao trong trình duyệt. Khi cùng một mục có ở cả hai nơi thì bản global được giữ.
- `scripts/address-book-sheet.gs`: các tab `address_book`, `abi_library`, `abi_bindings`, với các helper `tab_`, `readTable_`, `writeTable_` và script lock khi ghi.
- `src/pools/pool-ref.ts`: kiểu `PoolRef` và `detectPool`.

## Files to Create / Modify

- Create: `src/lib/pool-whitelist.ts`
- Create: `src/lib/pool-whitelist.test.ts`
- Modify: `src/lib/address-book-sheet.ts` (thêm transport `fetchPoolWhitelist` / `writePoolWhitelistOps` cùng parser)
- Modify: `scripts/address-book-sheet.gs` (tab `pool_whitelist`, action `pool_list` và `pool_write`, cập nhật comment Setup/Tabs)

## Data model

```ts
type WhitelistPool = {
  chainId: number
  /** v4 PoolId (lowercase) hoặc địa chỉ pool v2/v3 (lowercase). */
  id: string
  hookData: Hex            // mặc định '0x'
  ref: PoolRef             // metadata đã detect: version, token0/1 (address, symbol, decimals), fee/tickSpacing hoặc PoolKey
  scope: 'local' | 'global'
}
```

Cột trong sheet: `chain_id, id, hook_data, meta, updated_at`. `meta` là JSON của `PoolRef` (bigint, nếu có, được serialize theo `src/lib/json-bigint.ts`). Mỗi dòng là duy nhất theo cặp `(chain_id, id)`.

## Tasks & Steps

1. **Apps Script:**
   - Thêm hằng số `POOL_TAB = 'pool_whitelist'` và header tương ứng.
   - `doGet` thêm `action=pool_list`, trả `{ pools: [...] }`.
   - `doPost` thêm `action=pool_write` với `ops: [{ op: 'upsert', chainId, id, hookData, meta } | { op: 'remove', chainId, id }]`, có kiểm tra token và chạy trong script lock. Kiểm tra định dạng `id` (32 byte hoặc 20 byte hex), `hook_data` là hex, và `meta` không vượt `MAX_CELL_CHARS`. Giới hạn số op cho mỗi lần ghi. Sau khi ghi, trả lại toàn bộ danh sách.
   - Cập nhật comment đầu file (danh sách Tabs; nhắc phải deploy version mới).
2. **Transport (`address-book-sheet.ts`):** `parsePoolWhitelist(payload)` chỉ giữ những dòng đúng hình dạng và bỏ qua dòng hỏng, giống `parseRows`. Thêm `fetchPoolWhitelist()` và `writePoolWhitelistOps(ops, token)`. Dùng lại `call`, `SHEET_URL` và `setSheetError`.
3. **Store (`pool-whitelist.ts`):**
   - Local: key `pool-whitelist:<chainId>` trong localStorage. Bọc mọi lần đọc/ghi bằng try/catch, giống `recent-pools.ts`.
   - Global: bản sao trong bộ nhớ cộng một bản mirror trong localStorage. Đồng bộ theo đúng nhịp và các sự kiện của sổ địa chỉ (dùng lại hằng số và helper, không chép).
   - API: `usePoolWhitelist(chainId)` (dùng `useSyncExternalStore`) trả về danh sách gộp, trong đó bản global thắng khi trùng `id`. Thêm `addPools(chainId, refs, scope)`, `removePool(chainId, id, scope)`, `setHookData(chainId, id, hookData)`, và `moveScope(chainId, id, scope)` để chuyển một pool giữa local và global.
   - Khi `sheetEnabled` là false thì chỉ có local, và giao diện ẩn lựa chọn global.
4. **Thêm nhiều pool một lần:** `parsePoolInputs(text)` tách theo dòng, dấu phẩy hoặc khoảng trắng, bỏ trùng, và dùng `classifyPoolInput` để phân loại. Việc gọi `detectPool` cho từng input nằm ở trang (phase 4), mỗi input báo lỗi riêng.

## Todo

- [x] Thêm tab `pool_whitelist` và action `pool_list`/`pool_write` vào Apps Script
- [x] Thêm transport và parser trong `address-book-sheet.ts`
- [x] Viết store `pool-whitelist.ts` (local, global, gộp)
- [x] Viết `parsePoolInputs`
- [x] Unit test `pool-whitelist.test.ts` pass

## Verification

- `npx vitest run src/lib/pool-whitelist.test.ts`, gồm các ca:
  - `parsePoolWhitelist` bỏ dòng sai chain, sai id, sai hex hoặc meta hỏng.
  - Gộp local/global: bản global thắng khi trùng; khi một pool global bị xoá ở máy khác thì nó biến khỏi danh sách sau lần sync.
  - `parsePoolInputs` xử lý được input nhiều dòng, lẫn dấu phẩy, có dòng trùng và dòng sai.
  - Local store vẫn chạy khi localStorage ném lỗi.
- `npm run typecheck`. Các test hiện có của `address-book-sheet` vẫn pass.
- Thủ công: deploy Apps Script version mới lên sheet test; gọi `?action=pool_list` trả về `{ pools: [] }`.

## Risks

- `meta` trên sheet có thể bị sửa tay. Store chỉ dùng meta để hiển thị và tìm đường; trước khi swap, phase 4 chạy `detectPool` lại cho các pool của đường đã chọn.
- Phải deploy lại Apps Script. Bản deploy cũ trả `unknown action` cho `pool_list`, khi đó trang hiện lỗi sync nhưng whitelist local vẫn dùng được.
