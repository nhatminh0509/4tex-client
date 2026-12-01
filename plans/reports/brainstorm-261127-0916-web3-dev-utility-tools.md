---
title: Thêm các tool tiện ích cho dev web3
description: Hợp đồng brainstorm cho 9 tool mới trong 4tex, người dùng đã chọn ngày 2026-11-27
---

# Brainstorm: các tool tiện ích cho dev web3

## Outcome

4tex có thêm 9 tool cho developer. Mỗi tool có trang riêng, nằm trong menu header (role `developer`) và được quick search tìm thấy:

1. **Hash & selector**: tính keccak256 và sha256 cho text hoặc hex; lấy function selector (4 byte) và event topic từ một signature.
2. **ABI encoder**: `abi.encode` và `encodePacked` theo danh sách types và giá trị; decode dữ liệu thô theo types mà không cần ABI.
3. **Hex/bytes converter**: chuyển qua lại giữa hex, số thập phân, string UTF-8 và bytes32, có pad trái/phải và slice.
4. **Raw tx decoder**: decode một signed raw transaction (legacy, 2930, 1559, 4844, 7702), tìm lại người gửi và tính tx hash.
5. **CREATE/CREATE2**: tính trước địa chỉ contract từ deployer kèm nonce, hoặc kèm salt và init code (hay init code hash).
6. **Storage slot**: tính slot cho mapping (lồng nhau), phần tử mảng động, ERC-1967 và EIP-7201; đọc giá trị slot qua RPC đang cấu hình.
7. **ENS**: tra tên ra địa chỉ, tra ngược địa chỉ ra tên, kèm avatar và text records phổ biến (đọc trên mainnet).
8. **Merkle tree**: tạo root và proof từ danh sách lá kiểu OpenZeppelin `StandardMerkleTree` (ví dụ `address,uint256`), và kiểm tra một proof.
9. **Gas tracker**: base fee, priority fee theo percentile qua `eth_feeHistory`, kèm ước tính chi phí của một giao dịch theo gas limit.

## Constraints

- Theo mẫu hiện có: logic thuần trong `src/lib/<tool>.ts` có test vitest; trang trong `src/components/<tool>-page.tsx`; route trong `src/lib/hash-route.ts`; đăng ký trong `TOOLS` của `src/tools.ts`; nhãn tiếng Việt trong `src/lib/i18n-vi.ts`; SEO lấy từ `title`/`description`.
- Chỉ dùng `viem` cho hash, ABI, RLP, CREATE2, ENS và fee. Merkle tree tự viết theo đúng thuật toán của OpenZeppelin (sort cặp, double-hash lá) trừ khi bước plan thấy cần thêm `@openzeppelin/merkle-tree`.
- Đọc RPC (storage slot, ENS, gas) dùng transport và chain select có sẵn (`rpc-transport.ts`, `chain-select.tsx`).
- Input chính của mỗi trang được giữ trong URL như các trang decoder và swap, để có thể chia sẻ link.
- Tool nào cũng chạy hoàn toàn phía client và không cần ký hay gửi giao dịch.

## Non-goals

- Key/mnemonic tool: người dùng không chọn.
- Không làm vanity address, không quét approval, không làm multicall batch read.
- Không gom các tool đã có (Calculator, Convert, Text case) vào tool mới; Hex/bytes converter chỉ làm phần chuyển đổi bytes mà các tool đó còn thiếu.
- Không thêm backend hay proxy.

## Acceptance criteria

- 9 mục mới xuất hiện trong menu header ở cả EN và VI, mỗi mục mở đúng trang và có tiêu đề tab riêng.
- Mỗi module `src/lib` có test với giá trị tham chiếu đã biết. Ví dụ: `transfer(address,uint256)` cho ra `0xa9059cbb`, slot ERC-1967 implementation là `0x360894a1…bbc`, CREATE2 khớp ví dụ trong EIP-1014, và root/proof Merkle khớp kết quả của OpenZeppelin.
- Tải lại trang thì giữ nguyên input nhờ URL.
- `npm run typecheck`, `npm test` và `npm run build` đều chạy qua.
- Kiểm tra bằng trình duyệt trên dev server: mỗi trang hiển thị đúng kết quả cho một input mẫu, và không có lỗi console.

## Rủi ro chưa giải quyết

- 9 tool sẽ làm menu header dài thêm nhiều. Có thể cần gom theo nhóm (Encode, Address, Network). Bước plan sẽ quyết định việc này sau khi xem `app-header.tsx`.
- ENS chỉ có trên mainnet (và Sepolia), nên trang ENS cần báo rõ khi RPC mainnet chưa được cấu hình.
