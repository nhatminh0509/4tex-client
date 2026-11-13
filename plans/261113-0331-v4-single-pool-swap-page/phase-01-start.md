---
phase: 1
title: "Phase 1: Project scaffold, chains and wallets"
status: todo
priority: P1
effort: "4h"
dependencies: []
---

# Phase 1: Project scaffold, chains and wallets

## Overview

Create the Vite + React + TypeScript app at the repository root, the single chain/address table for 22 chains, the wagmi config with MetaMask and WalletConnect connectors, and the page shell with the wallet and chain bar.

## Requirements

- [x] Vite React-TS app with scripts `dev`, `build`, `typecheck`, `test` (vitest), `test:fork` (added in phase 6).
- [x] Dependencies: `wagmi@^3`, `viem@^2.57`, `@tanstack/react-query`. Dev: `vitest`. No `@uniswap/*` packages.
- [x] `src/v4/chains.ts` is the only place holding chain IDs, contract addresses, RPC defaults and PoolManager deploy blocks.
- [x] RPC per chain overridable by `VITE_RPC_<CHAINID>`; WalletConnect projectId read from `VITE_WC_PROJECT_ID`.
- [x] `.env.example` lists the variables; `.env` is git-ignored. Run `git init` if the repo is still not a git repository.

## Files to Create

- `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `.gitignore`, `.env.example`
- `src/main.tsx`, `src/App.tsx`, `src/wagmi.ts`
- `src/v4/chains.ts`
- `src/components/wallet-bar.tsx`

## Implementation Steps

1. Scaffold with `npm create vite@latest . -- --template react-ts` (directory currently holds only `.claude/`, `.agentkit/`, `plans/`), then add the dependencies above.
2. Write `src/v4/chains.ts`. For each chain: the `viem/chains` object, `poolManager`, `positionManager`, `stateView`, `quoter`, `universalRouter` (the row labelled "Universal Router", **not** "Universal Router 2.1.1"), `permit2`, `poolManagerDeployBlock`. Copy addresses from `https://raw.githubusercontent.com/Uniswap/docs/main/content/protocols/v4/deployments.mdx`; take deploy blocks from the PoolManager creation transaction on each chain's explorer. Chains: 1, 130, 10, 8453, 42161, 137, 7777777, 480, 196, 57073, 1868, 43114, 56, 42220, 143, 4326, 4217, 4663, 1301, 11155111, 84532, 421614. `viem/chains` names: mainnet, unichain, optimism, base, arbitrum, polygon, zora, worldchain, xLayer, ink, soneium, avalanche, bsc, celo, monad, megaeth, tempo, robinhood, unichainSepolia, sepolia, baseSepolia, arbitrumSepolia.
3. Write `src/wagmi.ts`: `createConfig` with all 22 chains, `http(import.meta.env[`VITE_RPC_${id}`] ?? undefined)` transports, connectors `metaMask()` and `walletConnect({ projectId })`. If the projectId is empty, omit the WalletConnect connector and show "WalletConnect needs VITE_WC_PROJECT_ID" in the bar instead of crashing.
4. Write `WalletBar`: chain selector (`useSwitchChain`), two connect buttons, connected address with disconnect.
5. Add a unit test that every entry in `chains.ts` has all seven addresses as valid checksummed addresses and a positive deploy block, and that chain IDs are unique.

## Todo

- [x] Scaffold app and install dependencies
- [x] Write `src/v4/chains.ts` for 22 chains, with deploy blocks
- [x] Write wagmi config with env RPC overrides and both connectors
- [x] Build `WalletBar` with chain switch
- [x] Unit test for the chain table
- [x] `.env.example`, `.gitignore`, `git init`

## Success Criteria

- `npm run typecheck`, `npm run build` and `npm test` pass.
- `npm run dev` shows the bar; MetaMask connects and switches between at least Base and Sepolia.

## Risks

- Robinhood Chain (4663) and Tempo (4217) are new; confirm the `viem/chains` entry is the mainnet ID listed in the docs and that a public RPC answers. If one has no working public RPC, keep it in the table and note that it needs `VITE_RPC_<id>`.
