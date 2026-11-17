# 4tex

Small web utilities for testing Uniswap, in one app. The header shows the project name, the menu of tools, and the network and wallet controls (MetaMask or WalletConnect). The network you pick applies to every tool.

| Tool | Menu | What it does |
|---|---|---|
| Home | Logo (`#/`) | Every tool, plus the tools you opened recently and most often (counted in this browser only). |
| Swap | `Swap` (`#/swap`) | Paste one exact pool and swap into it (below). |
| Explorer | `Explorer` (`#/tx/<hash>`, `#/address/<address>`) | One search box for a transaction hash or an address. A transaction reads like a block explorer, with ABIs you choose (see "Transaction view"); an address shows what it is and, for a contract, its functions to read, write and simulate (see "Address view"). |
| Wallet Connect Bridge | `Bridge` (`#/bridge`) | Act as a WalletConnect wallet for another dapp: paste its `wc:` link, approve the session, and every request is forwarded to the wallet connected here, which asks you to approve it. Or impersonate any address on the network selected in the header, like impersonator.xyz: the dapp sees that address, its transactions are simulated with `eth_call` (outcome, gas and decoded revert shown on the page) and never sent, and signature requests are shown and refused. Holds no key. Needs `VITE_WALLETKIT_PROJECT_ID`. |
| ABI library | `ABIs` (`#/abis`) | The ABIs saved in this browser and the contracts that use them (see "ABI library"). |
| Address book | `Address book` (`#/addresses`) | Every address you labelled or highlighted: add, edit, delete, search (see "Address labels and colors"). |
| API test | `API test` (`#/api`) | Send requests to an API imported from a Swagger or OpenAPI link, like Postman (see "API test"). |

Adding a tool takes three steps: a variant in the `Route` type and its parser in [src/lib/hash-route.ts](src/lib/hash-route.ts), an entry in the `TOOLS` list in [src/tools.ts](src/tools.ts) (the header menu and the browser tab title are built from it), and the page itself in [src/App.tsx](src/App.tsx). The project's name is `APP_NAME` in the same file.

## Swap

The Swap tool tests Uniswap pools: connect MetaMask or WalletConnect, paste one exact pool (a v4 PoolId or a v2/v3 pool address, or enter a v4 PoolKey), see its state, and swap into that pool through the Universal Router. v4 swaps can carry your own hookData. Results show the decoded `Swap` event, your balance changes, and decoded reverts (including errors raised inside a hook).

It routes nothing: the swap always goes to the pool you selected.

## API test

The API test tool (`#/api`) works like a small Postman. Paste an OpenAPI 3.x or Swagger 2.0 link (JSON or YAML) and it becomes a collection of requests, with an environment that holds `baseUrl`. Each request has params, headers, a body, checks on the status, a JSON field or the time, and extractions that copy a JSON value into the active environment (for example a login token for the next request). Collections, environments and history are kept in this browser; the Export and Import file buttons move collections and environments between browsers.

Requests to other origins need the API to allow CORS. In `npm run dev` they go through a local proxy at `/__api-proxy`, which forwards only http and https URLs, refuses calls from other sites, and does not forward your cookies. A production build has no proxy, so a request the browser blocks shows an error that names this.

Drag-and-drop steps that chain requests into a flow are planned for a later phase.

## Setup

```bash
npm install
cp .env.example .env   # then fill in the values
npm run dev            # http://localhost:5173
```

| Variable | Used by | Purpose |
|---|---|---|
| `VITE_WC_PROJECT_ID` | page | Reown (WalletConnect) project id. Without it only MetaMask is offered. |
| `VITE_WALLETKIT_PROJECT_ID` | page | Reown project id for the Wallet Connect Bridge, where the app acts as a wallet for another dapp. Use a separate project from `VITE_WC_PROJECT_ID`. Without it the bridge is off. |
| `VITE_RPC_<chainId>` | page | Optional RPC override per chain, e.g. `VITE_RPC_8453=http://127.0.0.1:8546` for a local fork. |
| `VITE_ETHERSCAN_API_KEY` | page | Optional Etherscan API V2 key: the transaction view uses it for verified ABIs that Sourcify and Blockscout lack, and as a source of transaction data. Compiled into the bundle, so anyone who loads the page can read it; use a free key you can rotate. The free tier does not cover every chain (for example Base, OP, BNB, Avalanche). |
| `FORK_RPC_URL` | `npm run test:fork` | Base RPC with historical state. Never exposed to the page. |

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Typecheck and production build to `dist/` |
| `npm run typecheck` | TypeScript only |
| `npm test` | Unit tests (v2/v3/v4 encoding, v2 quote math, PoolId, pool input detection, hook flags, revert decoding, chain table, icon URLs, ABI store and resolution order, proxy slots, signature lookup, router command decoding, call/event/trace decoding, hash routes) |
| `npm run test:fork` | Starts anvil on a Base fork (port 8546), deploys a test hook and two v4 pools, and runs end-to-end swaps through the real Universal Router: six on v4, plus v2/v3 detection and swaps against Base's real WETH/USDC v2 pair and v3 0.05% pool, plus decoding and call-tracing of a hooked swap and a mined hook revert. Needs Foundry and `FORK_RPC_URL`. Stops anvil on exit. |

## How it works

- **Chains**: [src/v4/chains.ts](src/v4/chains.ts) lists the 22 chains from Uniswap's v4 deployments page (all except the interop-alpha devnets) with PoolManager, PositionManager, StateView, Quoter, Universal Router, Permit2 and the block to start log scans from. It also holds the v2 factory (15 chains), the v3 factory and QuoterV2 (20 chains) from Uniswap's v2/v3 deployments pages, and each chain's wrapped native token read from `PositionManager.WETH9()`. Ink and Soneium have no v2 or v3. Sepolia has v3 only: its router uses a different v2 factory than Uniswap's docs list, so v2 pairs there are not accepted.
- **Pasting a pool**: 32-byte hex is a v4 PoolId; 20-byte hex is read on-chain (`fee()`+`tickSpacing()` means v3, `getReserves()` means v2) and must equal `factory.getPool`/`getPair` for its tokens, because the Universal Router derives v2/v3 pool addresses from the official factory. Other contracts are rejected.
- **Router**: the row labelled "Universal Router" on that page, not "Universal Router 2.1.1". It takes the single-swap structs without `minHopPriceX36`; see [src/v4/router.ts](src/v4/router.ts).
- **Pool lookup by PoolId**: `PositionManager.poolKeys(first 25 bytes)` first. That only knows pools that had a position minted through PositionManager, so it falls back to scanning `PoolManager` `Initialize` logs. The result is always re-hashed and must equal the PoolId.
- **v2/v3 swaps**: `V3_SWAP_EXACT_IN/OUT` or `V2_SWAP_EXACT_IN/OUT` with the original router's 5-field inputs (`main` of universal-router has since added a sixth). Quotes come from QuoterV2 (v3) or the v2 reserve formula. When one side is the wrapped native token you can pay or receive native currency: the router wraps (`WRAP_ETH`) before the swap and unwraps (`UNWRAP_WETH`) after it, returning anything unused; or switch the toggle to use the wrapped token directly. Not available on Celo (CELO is already an ERC20) and Tempo.
- **v4 swaps**: `V4_SWAP` with `SWAP_EXACT_IN_SINGLE` or `SWAP_EXACT_OUT_SINGLE`, then `SETTLE_ALL` and `TAKE_ALL`. Native ETH input always adds `SWEEP`, so any ETH the swap did not use comes back instead of staying in the router. ERC20 input needs an ERC20 approval to Permit2 and a Permit2 approval for the router.
- **Before sending**, the exact router call is simulated from your address. The quote comes from V4Quoter, where the hook sees the Quoter as `msg.sender`, so a hook that checks the caller can quote differently from the real swap; the simulation is the authoritative check.
- **When the Quoter reverts** (for example a hook that rejects the Quoter as caller), the error is decoded and you can enter the minimum received or maximum sent by hand; the router call is still simulated before sending.
- **Hook errors**: under "Hook ABI" choose an ABI you added (or add one) for the pool's hook, to decode its custom errors by name. The hook is aliased to that ABI; see the ABI library below.

### ABI library

The **ABIs** page (`#/abis`) manages the ABIs saved in this browser. An ABI is **always saved on its own, with a name**, never "for" a contract (a JSON array or a Foundry/Hardhat artifact; only the ABI is kept). A contract (network + address) uses an ABI by being **aliased** to it: pick one from the ABIs you added, or add a new ABI and alias it in one step. The same form appears everywhere a contract needs an ABI: next to a contract on a transaction page ("+ Add ABI", "Change"), under the swap form's hook, and on the ABIs tab, where aliases can also be switched in place or removed. One ABI can serve any number of contracts and changing an ABI changes it for all of them; deleting one also removes the aliases that used it (the button says how many). Names are unique (ignoring case), you can edit an ABI's name and content, see its functions, events and errors with their selectors, and search by ABI name, contract address, name or selector. Everything lives in `localStorage` only and never leaves the browser; clearing site data deletes it. ABIs saved per contract by earlier versions are moved into the library automatically on the first load (contracts that had the same ABI share one entry, named after the contract when its name is known).

### Address view

Search an address in **Explorer**, or go to `#/address/<address>?chain=<chainId>`. The overview says what the address is (an account, a contract with its size, a proxy with a link to its implementation, or an account with EIP-7702 delegated code), its name when an explorer knows it, its balance, nonce and where its ABI comes from (the same sources as the transaction view; "Use an ABI" aliases one of yours). A contract's functions are in three tabs:

- **Read**: view and pure functions, called on the latest state. One without arguments shows its value when opened.
- **Write**: sends a transaction from your connected wallet (switching it to the page's network first), which asks you to approve it; the link opens the transaction.
- **Simulate**: runs a write as an `eth_call` from any address you type, with a value for payable functions, and never sends it: it shows the result, the estimated gas, or the decoded revert reason.

Arguments are typed as text: digits or 0x hex for integers, `true`/`false`, 0x hex for bytes, and JSON for arrays and tuples (`["0x…", "1"]`, or an object by field name for a tuple).

### Transaction view

Open **Explorer** in the menu and search a transaction hash, or go to `#/tx/<hash>?chain=<chainId>` (hashes in "Recent swaps" and in the swap result link there; the icon next to them opens the chain's own explorer). The transaction, its receipt, logs and block come from the block explorers first (Blockscout, then Etherscan when `VITE_ETHERSCAN_API_KEY` is set, then Routescan on Ethereum, Avalanche and Blast), and the RPC answers only when none of them has the transaction, which is the only way a pending one is shown. The overview names the source. It shows the overview, the decoded input (for the Universal Router, each command and each `V4_SWAP` action), ERC20 transfers with symbol and decimals, every event, the revert reason of a failed transaction, and a call trace on request.

- **ABI per contract**, first match wins: the ABI the contract is aliased to (it replaces any explorer ABI), the ABIs this app ships for Uniswap contracts, Sourcify, Blockscout (the chains listed in [src/explorer/abi-sources.ts](src/explorer/abi-sources.ts)), then Etherscan when `VITE_ETHERSCAN_API_KEY` is set. Logs and calls no ABI decodes are tried against common ERC20/WETH/v2/v3 events, then against openchain's signature database (4byte.directory as fallback); those are marked **Guessed**.
- **By selector**: besides an address's own ABI, every call, event and error is matched by its selector (4 bytes, or topic0 for events) against **every ABI in your library**, aliased to a contract or not, on any network (ABIs aliased to a contract on the network being viewed are tried first). So an ABI decodes other contracts with the same interface too. Whatever an ABI of yours decoded (an aliased ABI, or a match by selector) is labelled with **that ABI's name**, and no "+ Add ABI" is offered next to it, since there is nothing left to add.
- **Nested calls**: a `bytes` argument that is calldata for another call is decoded too, recursively: the payloads of a `makeCalls(address[] targets, bytes[] data)`, a multicall or a bundle. The target is taken from the address next to the bytes (`target` beside `data`, or `targets[i]` beside `data[i]`); its ABI comes from your saved ABIs or the explorers. When no ABI has the function, calldata-shaped bytes (a selector plus whole 32-byte words) are looked up in the public signature database and shown as **Guessed**, accepted only if the signature re-encodes to exactly the same bytes. When that finds nothing either, the value says why ("No ABI for the target…" or "no known ABI or signature has the selector…") with a "+ Add ABI" button for the target. With no target, the bytes must be an exact re-encoding of a call known to the transaction, the common ERC20/Uniswap ABI or your library, so ordinary bytes are not mistaken for calls.
- **Address labels and colors**: the button next to any address (the tag icon; always visible on touch screens) opens a dialog to give it a **label** (up to 40 characters) and to turn its **highlight** on or off. You do not choose a color: a highlighted address is given a color of its own, chosen for you, and **no two highlighted addresses ever share one**, on any page. Each one takes the lowest color slot nobody uses and keeps it, so an address has the same color on every visit, switching a highlight off frees its color for the next address, and the colors of the others never change; colors follow the golden angle around the hue wheel (lightness steps once the hues start to crowd), so there is no fixed limit. With a label, **the label is shown instead of the address** (pointing at it shows the full address in a tooltip) and the color tints the text, in every place the address appears: overview, the "Transaction Action" line, logs, trace, arguments, contracts, the swap page's hook. Your label comes before a contract's own name there. Edit or remove it from the same button. **Pointing at an address, or tabbing onto it, underlines every other place that shows the same address** (no box, so nothing moves), in its own color when it has one. The **Address book** page lists every tagged address with its color, label and full address: add an address (a label, the highlight, or both), edit or delete one (delete asks to confirm), and search by label or address; changes show at once on every page. Tags saved by earlier versions with a chosen color are converted on first load (each gets a color of its own). Labels are kept in this browser (`localStorage`, keys `addr-tag:<address>`). When you add or edit a label, you choose where it applies: every network, or the networks you tick (the same contract address can hold different code on another network). The Address book page lists everything, or the labels that apply on one network. A tag saved before this with a single network keeps that network; one without a network applies everywhere. On wide screens (1100px and up, again at 1440px and 1920px) the transaction and ABI pages and the swap card open up, so full addresses and long values stay on one line. Highlighting works through a `data-addr` attribute on whatever shows an address and one listener on the page (see [src/lib/address-highlight.ts](src/lib/address-highlight.ts)), so a new tool gets it by showing addresses with `AddressText`. Addresses inside raw hex (for example the padded topics of an event nothing could decode) are not recognised.
- **Caching and Refresh**: a mined transaction does not change, so what the page loaded for it (the transaction, receipt, logs, token metadata, ABIs, decoding, the call trace once loaded, and the newest block behind the confirmation count) is kept for **5 minutes** and nothing is polled; only a transaction that is still pending is checked again every few seconds. The kept data also survives a **page reload**: it is saved in IndexedDB (`4tex-cache`) and brought back before the page is drawn, so a reload within 5 minutes shows the page at once without asking the RPC or the explorers. Older data is dropped, a record saved by another build of the app is ignored, and ABIs you saved are part of the cache key, so changing them decodes the transaction again. The header shows when the data was loaded ("Updated 9:41:27 AM"); **Refresh** loads it again now and also asks the ABI, name and signature sources afresh (a contract verified since then gets its ABI and name). Quotes, pool state and wallet data are never cached this way.
- **Contract names**: next to addresses the page shows the contract's name: a Uniswap contract this app knows, else the name an explorer gives it (`FiatTokenProxy → FiatTokenV2_2` for a proxy and its implementation), else, for an unverified token, its own `name()`. The name comes from the same Sourcify/Blockscout/Etherscan answer that provides the ABI, so it costs no extra request there, and is shown in the overview, logs, trace, contracts tab, the ABI library and argument lists (arguments show only names already known; they never trigger a lookup). Names are cached in this browser (`localStorage`, keys `contract-name:<chainId>:<address>`): a found name for 30 days, "no name found" for 1 day so a contract verified later is picked up, at most 1500 entries (the oldest are dropped). A lookup lost to a timeout or rate limit is not remembered as "no name".
- **Proxies**: the explorer's proxy data, or the EIP-1967 implementation/beacon slots and the older ZeppelinOS slot read at the transaction's block. The implementation's ABI is merged with the proxy's.
- **Call trace**: loaded only when you press "Load trace". Blockscout's raw trace (the same `callTracer` format) is used first on the chains it covers; otherwise the RPC's `debug_traceTransaction` with `callTracer`. Many public RPCs refuse it (Base's answers 401); the page then says so and remembers it for that RPC until reload. anvil supports it, so a local fork via `VITE_RPC_<chainId>` gives full traces.
- **Transaction data sources**: explorers are tried in order and a source that fails or does not have the transaction is skipped; the RPC is last. Explorer data is not checked against the chain, so a wrong or stale answer from an explorer is shown as it is. Revert replay, proxy slot reads and the `name()` of a token still call the RPC, because no explorer gives state at an arbitrary block.

## Known limitations

- `poolManagerDeployBlock` for Arbitrum, BNB Smart Chain and Arbitrum Sepolia could not be confirmed against public RPCs (they keep no history at those blocks); Robinhood Chain scans from genesis. A PoolId lookup that needs the log fallback can be slow there; set `VITE_RPC_<chainId>` to an archive RPC.
- v2 exact output can deliver slightly more than requested: the router's v2 module recomputes the output from what reached the pair after rounding the input up.
- Fee-on-transfer tokens, forked DEX factories (PancakeSwap, Sushi, custom) and multi-hop routes are not supported.
- `npm run test:fork` passes the fork RPC URL to anvil on the command line (anvil has no environment-variable form), so it is visible to local `ps` while the tests run.
- Native ETH balance change is computed from the balance across the transaction's block, so it is exact only if you sent nothing else in that block.

- Transaction view: an explorer's proxy implementation is the current one, not necessarily the one at the transaction's block; a guessed name comes from a public database and can be wrong when selectors collide (the decoder prefers a candidate whose re-encoding matches the calldata exactly). Blockscout's public instances for Zora, X Layer, BNB, Monad and Tempo did not answer browser requests on 2026-11-13 and are not used; on those chains the transaction view reads from the RPC unless `VITE_ETHERSCAN_API_KEY` is set.

## Manual checks

1. Run `npm run test:fork` and confirm all tests pass (17 at the time of writing).
2. MetaMask on a fork: start `anvil --fork-url <Base RPC> --chain-id 8453 --port 8546`, set `VITE_RPC_8453=http://127.0.0.1:8546`, add that RPC as a network in MetaMask, fund your account with `cast rpc anvil_setBalance <address> 0x56BC75E2D63100000 --rpc-url http://127.0.0.1:8546`, then swap a small amount in the page. Do not use anvil's default accounts on a Base fork: they carry EIP-7702 delegations to sweeper contracts that forward received ETH.
3. WalletConnect: with `VITE_WC_PROJECT_ID` set, choose WalletConnect, scan the QR code with a phone wallet on a testnet (for example Base Sepolia), and run one small swap.
