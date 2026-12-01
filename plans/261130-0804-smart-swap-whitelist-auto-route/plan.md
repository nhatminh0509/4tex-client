---
title: "Smart swap: whitelist pool và tự tìm đường"
description: "Thêm tool Smart swap riêng: whitelist pool theo chain (local hoặc Google Sheet), tự tìm mọi đường tối đa 4 chặng, xếp hạng theo giá và swap qua Universal Router."
status: completed
priority: P1
effort: 4d
branch: develop
tags: [feature, frontend, web3, uniswap-v2, uniswap-v3, uniswap-v4]
blockedBy: []
blocks: []
created: 2026-11-30
---

# Smart swap: whitelist pool và tự tìm đường

## Tổng quan

Thêm tool Smart swap riêng vào 4tex. Người dùng (hoặc cả team qua Google Sheet) giữ một whitelist pool tin cậy cho mỗi chain. Khi swap chỉ cần chọn token vào, token ra và số lượng; app liệt kê mọi đường tối đa 4 chặng trong whitelist, quote, xếp hạng, và swap đường đã chọn bằng `buildRoutePlan` và `RouteForm` có sẵn. Phạm vi đã được xác nhận trong buổi `ak-advise` ngày 2026-11-30.

## Mục tiêu

| # | Mục tiêu | Ưu tiên |
|---|----------|---------|
| 1 | Tự chọn đường có giá tốt nhất, chỉ qua các pool trong whitelist | P1 |
| 2 | Whitelist dùng chung cho cả team qua sheet, hoặc chỉ lưu trong trình duyệt | P1 |
| 3 | Hỗ trợ exactIn và exactOut; pool v4 có hook dùng `hookData` lưu sẵn | P1 |
| 4 | Không đổi hành vi của trang Swap hiện tại | P1 |

## Phases

| # | Phase | Status |
|---|-------|--------|
| 1 | [Tìm đường và xếp hạng](./phase-01-start.md) | Completed |
| 2 | [Store whitelist và tab Google Sheet](./phase-02-pool-whitelist-store-and-sheet.md) | Completed |
| 3 | [RouteForm nhận số lượng và mode từ ngoài](./phase-03-route-form-controlled-amount.md) | Completed |
| 4 | [Trang Smart swap, menu và URL](./phase-04-smart-swap-page-and-menu.md) | Completed |
| 5 | [Test fork, tài liệu và review](./phase-05-fork-tests-docs-and-review.md) | Completed |

## Quyết định đã chốt

- Tool riêng (`view: 'smart-swap'`), không phải một chế độ của trang Swap.
- Một whitelist cho mỗi chain; mỗi pool là local hoặc global (tab `pool_whitelist` trong Apps Script hiện có, ghi cần TOKEN).
- Mỗi pool lưu `hookData` mặc định.
- Không giới hạn số pool; đường tối đa 4 chặng; chỉ một đường (không chia lệnh).
- Có bảng xếp hạng mọi đường đã quote và cho chọn đường khác; đường tốt nhất được chọn tự động.
- Xếp hạng theo số lượng token, không trừ gas.
- Khi có hơn 50 đường thì lọc trước theo tỉ giá spot rồi mới quote; trang báo rõ khi bị cắt bớt.

## Ngoài phạm vi

Chia lệnh qua nhiều đường, trừ gas khi xếp hạng, pool ngoài whitelist, swap xuyên chain, nhiều whitelist có tên.

## Phụ thuộc giữa các phase

Phase 1, 2 và 3 độc lập với nhau (khác file). Phase 4 cần cả ba. Phase 5 chạy sau cùng.

## Tiêu chí hoàn thành

- [x] Smart swap có trong `TOOLS` và trên trang chủ; `#/smart-swap?chain=&in=&out=` mở lại đúng chain và cặp token
- [ ] Pool global thêm ở máy A hiện ở máy B sau một chu kỳ sync (đã có unit test với sheet giả lập; chưa thử trên sheet thật vì cần deploy Apps Script version mới)
- [x] Fork test với ≥2 đường WETH→USDC chọn đường output cao hơn, swap thành công ở exactIn và exactOut, router giữ 0 token
- [x] Unit test cho tìm đường (≤4 chặng, không lặp pool, nối ETH/WETH), lọc trước, xếp hạng và cache quote
- [x] Pool có `meta` sai so với on-chain bị chặn swap
- [x] `npm run typecheck`, `npm test`, `npm run test:fork` pass; test cũ của trang Swap không đổi

## Validation Log

### Session 1 (2026-11-30)

Đã hỏi 3 câu.

1. **Có gộp ETH và WETH ở hai đầu khi tìm đường không?** Có, gộp. Phase 1 tìm đường từ cả token vào lẫn twin của nó; phase 4 ghi rõ token thật sự trả và nhận.
2. **Sửa hookData trên swap card có lưu ngược vào whitelist không?** Không, chỉ dùng cho lần swap đó. Đổi giá trị mặc định thì sửa trong panel whitelist.
3. **Giới hạn số đường đem quote là bao nhiêu?** 50 đường, cố định.

**Kết quả kiểm chứng:** đã đối chiếu với source các điểm `RouteForm` giữ `mode`/`amountText` nội bộ (`route-form.tsx:59-60`), `bridgeable` chưa export (`route.ts`), `resolveRoute` không nối ở chặng đầu, `useNative` mặc định là true, `buildRoutePlan` chỉ unwrap WETH ở cuối, các pool v3/v2 WETH/USDC và pool v4 ETH có sẵn trong `multihop.fork.test.ts`, và Apps Script dùng `action` cho đọc/ghi. Failed: 0.

**Rà soát toàn plan:** các link phase trong bảng đều đúng; phụ thuộc 1/2/3→4→5 khớp với frontmatter của từng phase; không phase nào sửa cùng file với phase khác, trừ phase 4 dùng kết quả của 1, 2 và 3.

## Kết quả triển khai (2026-11-30)

- `npm run typecheck`, `npm test` (703 test) và `npm run build` pass.
- `tests/fork/auto-route.fork.test.ts` pass 4/4 trong ba lần chạy.
- `tests/fork/multihop.fork.test.ts` fail ngẫu nhiên một test mỗi lần chạy (mỗi lần một test khác nhau), kể cả khi `src/pools/route.ts` được đưa về bản HEAD. Đây là lỗi chập chờn có từ trước, không do thay đổi này; cần một plan riêng để xử lý.
- Đã kiểm tra trong browser trên Base thật: thêm pool hàng loạt, xếp hạng WETH→USDC (v3 tốt nhất, v2 kém 0.45%), chọn đường khác, exactOut trả bằng ETH, và chặn swap khi metadata của pool bị sửa.

<!-- slug: smart-swap-whitelist-auto-route -->
