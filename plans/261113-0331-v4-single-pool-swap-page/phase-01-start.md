---
phase: 1
title: "Phase 1: Dựng dự án, chain và ví"
status: todo
priority: P1
effort: "4h"
dependencies: []
---

# Phase 1: Dựng dự án, chain và ví

## Tổng quan

Tạo ứng dụng Vite + React + TypeScript ở gốc repo, bảng chain/địa chỉ duy nhất cho 22 chain, cấu hình wagmi với connector MetaMask và WalletConnect, và khung trang có thanh ví và chain.

## Yêu cầu

- [x] Ứng dụng Vite React-TS với các script `dev`, `build`, `typecheck`, `test` (vitest), `test:fork` (thêm ở phase 6).
- [x] Dependencies: `wagmi@^3`, `viem@^2.57`, `@tanstack/react-query`. Dev: `vitest`. Không dùng gói `@uniswap/*`.
- [x] `src/v4/chains.ts` là nơi duy nhất chứa chain ID, địa chỉ contract, RPC mặc định và block deploy của PoolManager.
- [x] RPC theo từng chain có thể ghi đè bằng `VITE_RPC_<CHAINID>`; projectId của WalletConnect đọc từ `VITE_WC_PROJECT_ID`.
- [x] `.env.example` liệt kê các biến; `.env` được git bỏ qua. Chạy `git init` nếu repo vẫn chưa là git repository.

## File cần tạo

- `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `.gitignore`, `.env.example`
- `src/main.tsx`, `src/App.tsx`, `src/wagmi.ts`
- `src/v4/chains.ts`
- `src/components/wallet-bar.tsx`

## Các bước thực hiện

1. Dựng khung bằng `npm create vite@latest . -- --template react-ts` (thư mục hiện chỉ có `.claude/`, `.agentkit/`, `plans/`), rồi thêm các dependency ở trên.
2. Viết `src/v4/chains.ts`. Với mỗi chain: đối tượng `viem/chains`, `poolManager`, `positionManager`, `stateView`, `quoter`, `universalRouter` (dòng có nhãn "Universal Router", **không phải** "Universal Router 2.1.1"), `permit2`, `poolManagerDeployBlock`. Chép địa chỉ từ `https://raw.githubusercontent.com/Uniswap/docs/main/content/protocols/v4/deployments.mdx`; lấy block deploy từ giao dịch tạo PoolManager trên explorer của từng chain. Các chain: 1, 130, 10, 8453, 42161, 137, 7777777, 480, 196, 57073, 1868, 43114, 56, 42220, 143, 4326, 4217, 4663, 1301, 11155111, 84532, 421614. Tên trong `viem/chains`: mainnet, unichain, optimism, base, arbitrum, polygon, zora, worldchain, xLayer, ink, soneium, avalanche, bsc, celo, monad, megaeth, tempo, robinhood, unichainSepolia, sepolia, baseSepolia, arbitrumSepolia.
3. Viết `src/wagmi.ts`: `createConfig` với cả 22 chain, transport `http(import.meta.env[`VITE_RPC_${id}`] ?? undefined)`, connector `metaMask()` và `walletConnect({ projectId })`. Nếu projectId rỗng thì bỏ connector WalletConnect và hiện "WalletConnect needs VITE_WC_PROJECT_ID" trên thanh thay vì để trang bị lỗi.
4. Viết `WalletBar`: ô chọn chain (`useSwitchChain`), hai nút kết nối, địa chỉ đã kết nối kèm nút ngắt kết nối.
5. Thêm unit test kiểm tra mọi mục trong `chains.ts` có đủ bảy địa chỉ hợp lệ đã checksum và block deploy dương, và các chain ID không trùng nhau.

## Việc cần làm

- [x] Dựng ứng dụng và cài dependency
- [x] Viết `src/v4/chains.ts` cho 22 chain, kèm block deploy
- [x] Viết cấu hình wagmi có ghi đè RPC bằng biến môi trường và cả hai connector
- [x] Dựng `WalletBar` có đổi chain
- [x] Unit test cho bảng chain
- [x] `.env.example`, `.gitignore`, `git init`

## Tiêu chí thành công

- `npm run typecheck`, `npm run build` và `npm test` qua.
- `npm run dev` hiện thanh trên cùng; MetaMask kết nối và đổi được ít nhất giữa Base và Sepolia.

## Rủi ro

- Robinhood Chain (4663) và Tempo (4217) là chain mới; cần xác nhận mục trong `viem/chains` đúng là chain ID mainnet ghi trong tài liệu và có RPC công khai trả lời. Nếu chain nào không có RPC công khai hoạt động, vẫn giữ nó trong bảng và ghi chú rằng cần `VITE_RPC_<id>`.
