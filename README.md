# 4tex

Small web utilities for testing Uniswap, in one app. The header shows the project name, the menu of tools, and the network and wallet controls (MetaMask or WalletConnect). The network you pick applies to every tool.

| Tool | Menu | What it does |
|---|---|---|
| Home | Logo (`#/`) | Every tool, plus the tools you opened recently and most often (counted in this browser only). |
| Swap | `Swap` (`#/swap?pool=<id>`, `#/swap?pools=<id>,<id>`) | Paste one exact pool and swap into it, or add pools to swap through up to four of them in one transaction (below). |
| Smart swap | `Smart swap` (`#/smart-swap?in=<token>&out=<token>`) | Keep a whitelist of pools; pick two tokens and the app finds, quotes and ranks every route through them, then swaps the best one (below). |
| Explorer | `Explorer` (`#/tx/<hash>`, `#/address/<address>`) | One search box for a transaction hash or an address. A transaction reads like a block explorer, with ABIs you choose (see "Transaction view"); an address shows what it is and, for a contract, its functions to read, write and simulate (see "Address view"). |
| Wallet Connect Bridge | `Bridge` (`#/bridge`) | Act as a WalletConnect wallet for another dapp: paste its `wc:` link, approve the session, and every request is forwarded to the wallet connected here, which asks you to approve it. While a transaction waits for your review, `Edit values` changes the values in its calldata, nested calls included, before it goes on. Or impersonate any address on the network selected in the header, like impersonator.xyz: the dapp sees that address, its transactions are simulated with `eth_call` (outcome, gas and decoded revert shown on the page) and never sent, and signature requests are shown and refused. The `Iframe` tab (`#/bridge?tab=iframe`) opens a dapp inside the page instead and speaks the Safe Apps protocol to it, so a dapp that supports Safe connects by itself, to the same wallet or impersonated address; a batch of transactions is sent one by one. Dapps that forbid embedding (Uniswap, 1inch and others) still need WalletConnect. Holds no key. WalletConnect needs `VITE_WALLETKIT_PROJECT_ID`; the `Iframe` tab does not. |
| ABI library | `ABIs` (`#/abis`) | The ABIs saved in this browser and the contracts that use them (see "ABI library"). |
| Address book | `Address book` (`#/addresses`) | Every address you labelled or highlighted: add, edit, delete, search (see "Address labels and colors"). |

Adding a tool takes three steps: a variant in the `Route` type and its parser in [src/lib/hash-route.ts](src/lib/hash-route.ts), an entry in the `TOOLS` list in [src/tools.ts](src/tools.ts) (the header menu and the browser tab title are built from it), and the page itself in [src/App.tsx](src/App.tsx). The project's name is `APP_NAME` in the same file.

## Swap

The Swap tool tests Uniswap pools: connect MetaMask or WalletConnect, paste one exact pool (a v4 PoolId or a v2/v3 pool address, or enter a v4 PoolKey), see its state, and swap into that pool through the Universal Router. v4 swaps can carry your own hookData. Results show the decoded `Swap` event, your balance changes, and decoded reverts (including errors raised inside a hook).

It routes nothing: the swap always goes to the pool you selected.

### Several pools

"Add a pool" turns the same page into a swap through a chain of pools you choose, still without routing: up to 4 pools, each shown with its own state and details, and the next pools must each trade the previous pool's output (when the first pool could start from either token, you pick which). The swap card keeps everything the one-pool card shows: settings with hookData and a hook ABI per v4 pool, the rate and details, a minimum received typed by hand when a quote fails (exact input only), decoded reverts and the result. The arrow between the panels reverses the route. Old `#/multihop` links open here. v2, v3 and v4 pools mix freely, and a v4 pool in native ETH can follow or precede a pool in WETH: the router unwraps or wraps in between. Exact input and exact output both work, and you can pay or receive native currency when the route starts or ends in the wrapped native token. Only the first token needs an approval. The URL keeps the pools in order (`pools=`), so a route can be reopened or shared.

One `execute` call carries one command per pool ([src/pools/route.ts](src/pools/route.ts)); every pool but the last sends its output to the router:

- **Exact input**: the first pool spends your amount; each next pool spends everything the router holds of its input (`CONTRACT_BALANCE`); only the last pool checks the minimum received.
- **Exact output**: quoted backward from the last pool. Each intermediate amount is raised by your slippage before the pool that produces it is quoted, so a pool can need a little more than quoted without reverting. Each pool buys exactly its amount, and the router `SWEEP`s what is left of every intermediate token back to you.
- **v4 pools** run as their own `V4_SWAP` with `SETTLE`, `SWAP_EXACT_IN_SINGLE`/`SWAP_EXACT_OUT_SINGLE` and `TAKE` (whole open delta), so they can sit between v2/v3 steps.

## Smart swap

Smart swap routes only through a whitelist of pools you keep, one list per network ([src/pools/auto-route.ts](src/pools/auto-route.ts)). Paste v4 PoolIds or v2/v3 pool addresses (many at once, one per line); each is checked with the same lookup as the Swap page. A pool is kept in this browser, or in the shared Google Sheet so the whole team sees it (needs `VITE_ADDRESS_BOOK_SHEET_URL`; changing a shared pool asks for the sheet token). Each v4 pool keeps a default hookData.

Pick the token you pay and the token you receive, and type an amount on the swap card:

- Every route of 1 to 4 whitelisted pools is listed, each pool used once. Native ETH and WETH count as one token at both ends and between pools: the router wraps or unwraps.
- When there are more than 50 routes, the 50 with the best spot price are quoted (routes through empty pools are dropped); the page says how many were quoted.
- Quotes share the pools routes have in common, so a shared pool is quoted once. Routes rank by amount out (exact input) or amount in (exact output); gas is not counted.
- The best route is chosen; click another to swap it instead. Before the swap card opens, the pools of the route are looked up on-chain again, and a pool that no longer matches the whitelist blocks the swap. hookData changed on the swap card applies to that swap only.

The swap itself is the one the Swap page sends for a chain of pools (see "Several pools").

## Shared sheet

The address book, the ABI library and the Smart swap pool whitelist can be shared through one Google Sheet, read and written by the Apps Script in [scripts/address-book-sheet.gs](scripts/address-book-sheet.gs) (setup steps at the top of that file; the app finds it through `VITE_ADDRESS_BOOK_SHEET_URL`). The script is a generic store: each tab is a table whose first row names its columns, and the app sends rows to add or replace by key columns, or to delete by matching columns. What each tab holds (`address_book`, `abi_library`, `abi_bindings`, `pool_whitelist`) and every rule about it, such as one highlight color per address or removing an ABI's aliases with it, is in [src/lib/address-book-sheet.ts](src/lib/address-book-sheet.ts), so a new kind of shared data needs no change to the script. Reads are open to anyone with the URL; every write needs the token kept in the script's properties, typed by the user for each change.

## Setup

```bash
npm install
cp .env.example .env   # then fill in the values
npm run dev            # http://localhost:5173
```

| Variable | Used by | Purpose |
|---|---|---|
| `VITE_WC_PROJECT_ID` | page | Reown (WalletConnect) project id. Without it only MetaMask is offered. |
| `VITE_WALLETKIT_PROJECT_ID` | page | Reown project id for the Wallet Connect Bridge, where the app acts as a wallet for another dapp. Use a separate project from `VITE_WC_PROJECT_ID`. Without it only the bridge's `Iframe` tab works. |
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
| `npm run test:fork` | Starts anvil on a Base fork (port 8546), deploys a test hook and two v4 pools, and runs end-to-end swaps through the real Universal Router: six on v4, plus v2/v3 detection and swaps against Base's real WETH/USDC v2 pair and v3 0.05% pool, plus decoding and call-tracing of a hooked swap and a mined hook revert, plus multi-pool routes (v3 → v4 and v4 → v3 → v2, exact input and output, native currency at both ends) that must leave the router empty. `npm run test:fork -- multihop` runs one file. Needs Foundry and `FORK_RPC_URL`. Stops anvil on exit. |

## How it works

- **Chains**: [src/v4/chains.ts](src/v4/chains.ts) lists the 22 chains from Uniswap's v4 deployments page (all except the interop-alpha devnets) with PoolManager, PositionManager, StateView, Quoter, Universal Router, Permit2 and the block to start log scans from. It also holds the v2 factory (15 chains), the v3 factory and QuoterV2 (20 chains) from Uniswap's v2/v3 deployments pages, and each chain's wrapped native token read from `PositionManager.WETH9()`. Ink and Soneium have no v2 or v3. Sepolia has v3 only: its router uses a different v2 factory than Uniswap's docs list, so v2 pairs there are not accepted.
- **Pasting a pool**: 32-byte hex is a v4 PoolId; 20-byte hex is read on-chain (`fee()`+`tickSpacing()` means v3, `getReserves()` means v2) and must equal `factory.getPool`/`getPair` for its tokens, because the Universal Router derives v2/v3 pool addresses from the official factory. Other contracts are rejected.
- **Router**: the row labelled "Universal Router" on that page, not "Universal Router 2.1.1". It takes the single-swap structs without `minHopPriceX36`; see [src/v4/router.ts](src/v4/router.ts).
- **Pool lookup by PoolId**: `PositionManager.poolKeys(first 25 bytes)`. That only knows pools that had a position minted through PositionManager; for any other pool, enter its PoolKey on the "v4 pool key" tab. Event logs are never scanned (`eth_getLogs` is too heavy for the RPC). The result is always re-hashed and must equal the PoolId.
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
- **Call trace**: loaded with the page from Blockscout's raw trace (the same `callTracer` format) on the chains it covers, then from a public trace RPC built into the app (`DEFAULT_TRACE_RPCS` in `src/explorer/trace.ts`; Base: `base.drpc.org`). The RPCs you set in Settings are asked with `debug_traceTransaction` only when you press "Load trace", and only when neither of those has the trace. Many public RPCs refuse it (Base's answers 401); the page then says so and remembers it for that RPC until reload. anvil supports it, so a local fork via `VITE_RPC_<chainId>` gives full traces.
- **Transaction data sources**: explorers are tried in order and a source that fails or does not have the transaction is skipped; the RPC is last. Explorer data is not checked against the chain, so a wrong or stale answer from an explorer is shown as it is. Revert replay, proxy slot reads and the `name()` of a token still call the RPC, because no explorer gives state at an arbitrary block.

## Known limitations

- A v4 PoolId is found only when a position was minted in the pool through PositionManager; otherwise its PoolKey has to be entered by hand.
- The NFT page's item activity comes from Blockscout only, so it is missing on networks without a Blockscout explorer or while it does not answer. A contract's creator comes from Sourcify (verified contracts) or Blockscout.
- v2 exact output can deliver slightly more than requested: the router's v2 module recomputes the output from what reached the pair after rounding the input up.
- Fee-on-transfer tokens and forked DEX factories (PancakeSwap, Sushi, custom) are not supported. Smart swap sends the whole amount through one route; it does not split an order across routes.
- `npm run test:fork` passes the fork RPC URL to anvil on the command line (anvil has no environment-variable form), so it is visible to local `ps` while the tests run.
- Native ETH balance change is computed from the balance across the transaction's block, so it is exact only if you sent nothing else in that block.

- Transaction view: an explorer's proxy implementation is the current one, not necessarily the one at the transaction's block; a guessed name comes from a public database and can be wrong when selectors collide (the decoder prefers a candidate whose re-encoding matches the calldata exactly). Blockscout's public instances for Zora, X Layer, BNB, Monad and Tempo did not answer browser requests on 2026-11-13 and are not used; on those chains the transaction view reads from the RPC unless `VITE_ETHERSCAN_API_KEY` is set.

## Manual checks

1. Run `npm run test:fork` and confirm all tests pass (17 at the time of writing).
2. MetaMask on a fork: start `anvil --fork-url <Base RPC> --chain-id 8453 --port 8546`, set `VITE_RPC_8453=http://127.0.0.1:8546`, add that RPC as a network in MetaMask, fund your account with `cast rpc anvil_setBalance <address> 0x56BC75E2D63100000 --rpc-url http://127.0.0.1:8546`, then swap a small amount in the page. Do not use anvil's default accounts on a Base fork: they carry EIP-7702 delegations to sweeper contracts that forward received ETH.
3. WalletConnect: with `VITE_WC_PROJECT_ID` set, choose WalletConnect, scan the QR code with a phone wallet on a testnet (for example Base Sepolia), and run one small swap.
