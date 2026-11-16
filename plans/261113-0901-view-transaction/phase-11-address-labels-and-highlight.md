---
phase: 11
title: "Label, màu và highlight khi hover cho địa chỉ"
status: completed
priority: P3
effort: "0.5d"
dependencies: [4]
---

# Phase 11: Label, màu và highlight khi hover cho địa chỉ

## Goal

Cho người dùng đặt label và chọn màu cho một địa chỉ; label và màu hiện ở mọi nơi địa chỉ đó xuất hiện, và khi trỏ vào một địa chỉ thì mọi chỗ khác hiện cùng địa chỉ đó sáng lên. Phạm vi do người dùng yêu cầu ngày 2026-11-16.

## Files to Create / Modify

- Create: `src/lib/address-book.ts` (kho label/màu trong `localStorage`, khóa `addr-tag:<address>`; bản sao trong bộ nhớ có tham chiếu ổn định để `useSyncExternalStore` so sánh rẻ; bảng 8 màu theo hue oklch; `getAddressTag`, `saveAddressTag`, `removeAddressTag`, `listAddressTags`, `useAddressTag`).
- Create: `src/lib/address-highlight.ts` (`ADDR_ATTR`, `addrKey`, `hotRule`, `addressAt`, `installAddressHighlight`).
- Create: `src/components/address-tag-editor.tsx` (một hộp thoại cho cả app: label, chọn màu, Save / Remove; mở bằng `openAddressEditor(address)`).
- Modify: `src/components/tx-view/value-view.tsx` (`AddressText` hiện label, tô màu, có nút gắn label, thêm `data-addr`, thêm chế độ `compact` cho địa chỉ nằm trong câu), `src/App.tsx` (cài bộ highlight, gắn hộp thoại), `src/components/ui.tsx` (icon `tag`), `src/components/tx-view/call-trace.tsx` và `tx-view.tsx` (người gửi trong trace và dòng Transaction Action dùng `AddressText` compact), `src/components/pool-state.tsx` (hook của pool), `src/styles.css`.

## Quyết định thiết kế

- **Label theo địa chỉ, không theo mạng:** một địa chỉ là cùng một thực thể trên mọi mạng (tài khoản, hoặc contract ở địa chỉ CREATE2). Đổi sang theo mạng được nếu cần, nhưng sẽ phải đặt lại cùng một label cho từng mạng.
- **Highlight bằng một bộ lắng nghe chung, không dùng state của React:** phần tử nào hiện địa chỉ mang `data-addr="<chữ thường>"`; `mouseover`/`focusin` ở document tìm phần tử gần nhất có thuộc tính đó rồi ghi **một luật CSS** `[data-addr="0x…"]{…}` vào thẻ `<style>`. Rê chuột không làm component nào render lại, và chỗ nào hiện địa chỉ bằng `AddressText` (kể cả tool thêm sau này) tự có highlight. Giá trị được kiểm bằng regex `^0x[0-9a-f]{40}$` trước khi vào CSS nên không chèn được CSS.
- **Màu cá nhân dùng cho cả highlight:** địa chỉ có màu thì viền sáng bằng màu đó, không thì dùng màu nhấn của app. Màu theo hue oklch cùng độ sáng nên đọc được ở cả nền sáng lẫn tối.
- **Nút gắn label:** chỉ hiện khi trỏ hoặc focus vào địa chỉ (không làm rối các bảng dày địa chỉ), luôn hiện trên màn hình cảm ứng (`@media (hover: none)`). Bấm vào label đang có để sửa hoặc xóa. Chỉ đặt màu không cần label cũng được.
- **Không thêm:** trang danh sách địa chỉ đã gắn label, xuất/nhập, đồng bộ giữa máy. Có thể thêm sau như một tool mới trong `src/tools.ts`.

## Chỉnh sau lần đầu (2026-11-16)

- **Label thay cho địa chỉ:** địa chỉ có label hiện label (chữ thường, không còn nhãn dạng khung cạnh địa chỉ), rê vào thì tooltip (`title`) là địa chỉ đầy đủ. Màu chỉ tô chữ (trộn với màu chữ để đọc được ở cả nền sáng và tối), không còn nền hay gạch chân đáy. Sửa hoặc xóa label bằng nút hình thẻ.
- **Highlight không có khung:** hover chỉ gạch chân (2px) và đổi màu chữ sang màu của địa chỉ (hoặc màu nhấn của app), không outline, không nền; luật chỉ áp lên chữ của `AddressText` và phần tử mang `data-addr` ngoài `AddressText` (ví dụ hook trong thẻ pool, nay dùng `AddressText` compact). Test khẳng định luật không chứa outline, border, background, box-shadow, padding, margin.
- **Dòng Transaction Action dùng label:** `ContractNameOr` ưu tiên label của người dùng, rồi tên contract (Uniswap có sẵn, explorer, token), rồi `fallback`; cả "via …" của dòng Swap và "on …" của dòng Call đều dùng nó (trước đó chỉ đọc tên có sẵn nên không hiện label). Không có gì để hiện thì không hiện cả chữ "via".
- **Bố cục dãn trên màn hình to:** từ 1100px cột trang tx/ABIs rộng 1200px và thẻ swap 520px; từ 1440px là 1400px và 560px (header cũng rộng lề hơn); từ 1920px là 1680px. Kiểm tra ở 1920, 1280 và 375px: không cuộn ngang ở trang nào, hash nằm một dòng.

- **Danh sách chuyển token không còn khung cuộn:** `.xfer-list` từng có `max-height: 260px; overflow: auto`, khung này cắt phần được vẽ ở mép (kể cả khung highlight kiểu cũ) và cắt chữ ở mép phải. Giờ không có khung cuộn; mỗi hàng chia thành ba cụm From / To / For cùng chia chiều ngang và tự xuống dòng khi hẹp. Kiểm tra bằng tx có 4 lượt chuyển USDC giữa các địa chỉ có label: không có phần tử tổ tiên nào cuộn hoặc cắt, mọi hàng vừa khít chiều rộng, hover chỉ gạch chân (outline, border, nền, bóng đều không có).

## Trang Address book (bổ sung ngày 2026-11-16)

Mục **Address book** trong menu (`#/addresses`, khai báo ở `src/tools.ts`) để quản lý danh bạ: thêm địa chỉ (cần địa chỉ hợp lệ và ít nhất một label hoặc màu; địa chỉ đã có thì form chuyển thành "Update"), danh sách hiện chấm màu, label, địa chỉ đầy đủ dạng checksum và nút sao chép, Edit nạp lại form, Delete hai bước (có Keep), tìm theo label, địa chỉ hoặc tên màu. Dùng lại `ColorPicker` (tách ra từ hộp thoại gắn label) và bộ đếm phiên bản mới `useAddressBookVersion` của kho. Không làm xuất/nhập; có thể thêm sau nếu cần sao lưu.

## Màu tự gán, duy nhất (yêu cầu bổ sung ngày 2026-11-16)

Người dùng không chọn màu: chỉ bật hoặc tắt "có màu", và màu trong cùng một trang không được trùng. Thay bảng 8 màu chọn tay bằng **ô màu (slot)**:

- Bản ghi là `{ label?, slot? }`; có `slot` nghĩa là địa chỉ được tô màu. Bật highlight thì địa chỉ nhận ô nhỏ nhất chưa ai dùng và giữ nguyên ô đó (đổi label hay lưu lại không đổi màu); tắt hoặc xóa thì ô được trả lại cho địa chỉ kế tiếp và màu của các địa chỉ khác không dịch chuyển.
- Ô màu là cấp toàn danh bạ nên duy nhất trên mọi trang, và ổn định giữa các lần xem. Hue theo góc vàng (`25 + slot × 137.508°`) nên mỗi ô mới rơi xa các ô trước, không giới hạn số lượng; cứ 8 ô thì đổi độ sáng (62%, 52%, 72%) để các hue gần nhau vẫn phân biệt được. Test khẳng định 8 hue đầu cách nhau ít nhất 25° và 40 địa chỉ nhận 40 màu khác nhau.
- **Chuyển dữ liệu cũ khi đọc:** bản ghi có `color` kiểu tên (ví dụ `violet`) trở thành bản ghi có ô màu riêng, kể cả khi hai địa chỉ từng chọn cùng một màu; ô bị hai bản ghi cùng nhận thì bản đầu giữ, bản sau nhận ô mới; bản ghi đã sửa được ghi lại.
- Giao diện: hộp thoại và trang Address book có công tắc "Highlight with a color" kèm chấm màu xem trước ("a color is picked when you save" khi chưa có); bỏ bộ chọn màu, bỏ tìm theo tên màu.

## Verification

- `npm test` (169 test: kho label gồm tên/màu/xóa khi rỗng, màu ngoài bảng bị bỏ, giới hạn độ dài, tham chiếu ổn định, thông báo thay đổi, đọc bản lưu cũ và bỏ mục hỏng, sắp xếp; luật CSS không chèn được, `addrKey`, `addressAt`), `npm run typecheck`, `npm run build`, `npm run build:single`, `npm run test:fork` qua.
- Trên trình duyệt với swap v4 thật trên Base: đặt label "Universal Router" màu tím từ nút ở Overview thì label và màu hiện ngay ở cả hai chỗ trong Overview; tab Logs có 4 chỗ cùng địa chỉ. Trỏ vào Router thì cả 4 chỗ sáng viền màu tím, trỏ sang WETH thì chuyển sang 2 chỗ của WETH, trỏ ra ngoài hoặc rời trang thì tắt; kiểm tra cả bằng sự kiện giả lập lẫn con trỏ thật (hai ô cùng sáng khi trỏ vào một ô). Tải lại trang thì label còn; sửa qua label, xóa, và chỉ đặt màu (WETH, xanh lá, không label) đều đúng. Ở 375px: nút gắn label luôn hiện, ô màu 36px, hộp thoại gọn, không cuộn ngang.

## Risks

- Địa chỉ nằm trong chuỗi hex thô (ví dụ topic có đệm của event chưa decode được) không được nhận ra nên không sáng.
- Label nằm trong `localStorage` của trình duyệt này; xóa dữ liệu trang là mất.

## Todo

- [x] Kho label và màu theo địa chỉ
- [x] Bộ highlight khi hover và focus
- [x] `AddressText` hiện label/màu, nút sửa; hộp thoại đặt label và chọn màu
- [x] Các chỗ hiện địa chỉ dạng chữ trơn chuyển sang `AddressText`
- [x] Test, kiểm tra trên trình duyệt (hover, tải lại, mobile), README
