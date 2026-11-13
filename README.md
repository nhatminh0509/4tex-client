# v4 pool swap

A single page for testing Uniswap v4 pools and hooks: connect MetaMask or WalletConnect, pick one exact pool by PoolId or PoolKey, see its state, and swap into that pool through the Universal Router with your own hookData. Results show the decoded `Swap` event, your balance changes, and decoded reverts (including errors raised inside a hook).

It routes nothing: the swap always goes to the pool you selected.

## Setup

```bash
npm install
cp .env.example .env   # then fill in the values
npm run dev            # http://localhost:5173
```

| Variable | Used by | Purpose |
|---|---|---|
| `VITE_WC_PROJECT_ID` | page | Reown (WalletConnect) project id. Without it only MetaMask is offered. |
| `VITE_RPC_<chainId>` | page | Optional RPC override per chain, e.g. `VITE_RPC_8453=http://127.0.0.1:8546` for a local fork. |
| `FORK_RPC_URL` | `npm run test:fork` | Base RPC with historical state. Never exposed to the page. |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Typecheck and production build to `dist/` |
| `npm run typecheck` | TypeScript only |
| `npm test` | Unit tests (encoding, PoolId, hook flags, revert decoding, chain table) |
| `npm run test:fork` | Starts anvil on a Base fork (port 8546), deploys a test hook and two pools, and runs six end-to-end swaps through the real Universal Router. Needs Foundry and `FORK_RPC_URL`. Stops anvil on exit. |

## How it works

- **Chains**: [src/v4/chains.ts](src/v4/chains.ts) lists the 22 chains from Uniswap's v4 deployments page (all except the interop-alpha devnets) with PoolManager, PositionManager, StateView, Quoter, Universal Router, Permit2 and the block to start log scans from.
- **Router**: the row labelled "Universal Router" on that page, not "Universal Router 2.1.1". It takes the single-swap structs without `minHopPriceX36`; see [src/v4/router.ts](src/v4/router.ts).
- **Pool lookup by PoolId**: `PositionManager.poolKeys(first 25 bytes)` first. That only knows pools that had a position minted through PositionManager, so it falls back to scanning `PoolManager` `Initialize` logs. The result is always re-hashed and must equal the PoolId.
- **Swap**: `V4_SWAP` with `SWAP_EXACT_IN_SINGLE` or `SWAP_EXACT_OUT_SINGLE`, then `SETTLE_ALL` and `TAKE_ALL`. Native ETH input always adds `SWEEP`, so any ETH the swap did not use comes back instead of staying in the router. ERC20 input needs an ERC20 approval to Permit2 and a Permit2 approval for the router.
- **Before sending**, the exact router call is simulated from your address. The quote comes from V4Quoter, where the hook sees the Quoter as `msg.sender`, so a hook that checks the caller can quote differently from the real swap; the simulation is the authoritative check.
- **When the Quoter reverts** (for example a hook that rejects the Quoter as caller), the error is decoded and you can enter the minimum received or maximum sent by hand; the router call is still simulated before sending.
- **Hook errors**: paste the hook's ABI (JSON array, or Foundry/Hardhat artifact) under "Hook ABI" to decode its custom errors by name. It is remembered per chain and hook address in the browser.

## Known limitations

- `poolManagerDeployBlock` for Arbitrum, BNB Smart Chain and Arbitrum Sepolia could not be confirmed against public RPCs (they keep no history at those blocks); Robinhood Chain scans from genesis. A PoolId lookup that needs the log fallback can be slow there; set `VITE_RPC_<chainId>` to an archive RPC.
- `npm run test:fork` passes the fork RPC URL to anvil on the command line (anvil has no environment-variable form), so it is visible to local `ps` while the tests run.
- Native ETH balance change is computed from the balance across the transaction's block, so it is exact only if you sent nothing else in that block.

## Manual checks

1. Run `npm run test:fork` and confirm six passing tests.
2. MetaMask on a fork: start `anvil --fork-url <Base RPC> --chain-id 8453 --port 8546`, set `VITE_RPC_8453=http://127.0.0.1:8546`, add that RPC as a network in MetaMask, fund your account with `cast rpc anvil_setBalance <address> 0x56BC75E2D63100000 --rpc-url http://127.0.0.1:8546`, then swap a small amount in the page. Do not use anvil's default accounts on a Base fork: they carry EIP-7702 delegations to sweeper contracts that forward received ETH.
3. WalletConnect: with `VITE_WC_PROJECT_ID` set, choose WalletConnect, scan the QR code with a phone wallet on a testnet (for example Base Sepolia), and run one small swap.
