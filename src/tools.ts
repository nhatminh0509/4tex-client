import { routeHref, type Route } from './lib/hash-route'
import { t } from './lib/i18n'

/** The project's name: shown in the header, the browser tab title and the wallet's connection prompt. */
export const APP_NAME = '4tex'

/** The search description of the home page. */
export const HOME_DESCRIPTION = 'Small web utilities for testing Uniswap and Ethereum: swap on one exact pool, explore transactions, decode calldata, and more.'

/** A kind of user a tool is grouped under on the home page. */
export type Role = 'trader' | 'developer'

/** The role groups on the home page, in the order they are shown. */
export const ROLES: readonly { id: Role; heading: string }[] = [
  { id: 'trader', heading: 'For traders' },
  { id: 'developer', heading: 'For developers' },
]

/**
 * One tool of the app. The header menu, the browser tab title and the search description are built from this list, so
 * adding a tool is: a `Route` variant in `lib/hash-route.ts`, an entry here, and the page for it in `App.tsx`.
 */
export type Tool = {
  /** The route that opens it; also tells which menu entry is current, and keys the tool's usage count. */
  view: Route['view']
  /** Other routes that are pages of the same tool (the explorer's address page, say). */
  views?: readonly Route['view'][]
  /** The menu entry. */
  label: string
  /** What the tool is for, shown as the entry's tooltip and in the browser tab title. */
  title: string
  /** The search description of the tool's pages: one sentence, read by search engines and link previews. */
  description: string
  /** A browser tab title for one of its pages, when the page says more than the tool's title. */
  pageTitles?: Partial<Record<Route['view'], string>>
  /** Where the entry links to; the selected network is passed for tools that depend on it. */
  href: (chainId: number) => string
  /** The roles the tool is grouped under on the home page. Settings pages have none. */
  roles?: readonly Role[]
  /** Pages of the viewer's own saved data: kept out of search results. */
  noindex?: boolean
  /** The header menu the entry sits in; a tool without one is a link of its own in the header. */
  group?: ToolGroup
}

/** A header menu that holds several tools. */
export type ToolGroup = 'encode' | 'address' | 'utils'

/** The header menus, in the order they are shown after the tools of their own. */
export const TOOL_GROUPS: readonly { id: ToolGroup; label: string }[] = [
  { id: 'encode', label: 'Encode' },
  { id: 'address', label: 'Address' },
  { id: 'utils', label: 'Utils' },
]

/** The features, in the header menu. */
export const TOOLS: readonly Tool[] = [
  {
    view: 'swap', label: 'Swap', title: 'Swap on exact pools',
    description: 'Swap into one exact Uniswap pool, or through a chain of pools mixing v2, v3 and v4: paste each v4 PoolId or v2/v3 pool address, check its state, and swap through the Universal Router.',
    href: () => routeHref({ view: 'swap' }), roles: ['trader'],
  },
  {
    view: 'smart-swap', label: 'Smart swap', title: 'Swap through your whitelist of pools',
    description: 'Keep a whitelist of trusted Uniswap v2, v3 and v4 pools, in this browser or shared with your team. Pick two tokens: every route of up to four whitelisted pools is quoted and ranked, and the best one is swapped through the Universal Router.',
    href: (chainId) => routeHref({ view: 'smart-swap', chainId }), roles: ['trader'],
  },
  {
    view: 'tx',
    views: ['address', 'nft'],
    label: 'Explorer',
    title: 'Explore transactions, addresses and contracts',
    description: 'Read any Ethereum transaction, address or NFT like a block explorer, with calldata decoded by ABI or public signatures, a call trace and money flow.',
    pageTitles: { tx: 'Transaction', address: 'Address', nft: 'NFT' },
    href: (chainId) => routeHref({ view: 'tx', chainId }),
    roles: ['developer'],
  },
  {
    view: 'decode', label: 'Decoder', title: 'Decode calldata or an event',
    description: 'Decode EVM calldata, revert data or event logs into function names and arguments, using an ABI or public signature databases.',
    href: () => routeHref({ view: 'decode' }), roles: ['developer'],
  },
  {
    view: 'bridge', label: 'WC Bridge', title: 'Wallet Connect Bridge',
    description: 'Connect a dapp to your wallet over WalletConnect or in an iframe, or simulate the transactions of any address, without holding a key.',
    href: () => routeHref({ view: 'bridge' }), roles: ['developer'],
  },
  {
    view: 'simulate', views: ['simulation'], label: 'Simulator', title: 'Simulate a call or transaction',
    pageTitles: { simulation: 'Simulated transaction' },
    description: 'Paste a cast command, a transaction JSON or a viem error log and run it as an eth_call: see whether it succeeds or reverts, and why. Nothing is sent.',
    href: () => routeHref({ view: 'simulate' }), roles: ['developer'],
  },
  {
    view: 'sign', label: 'Signatures', title: 'Sign and verify messages and typed data',
    description: 'Sign a message or EIP-712 typed data with your wallet, typing the struct types and filling in the message field by field, verify signatures of keys and smart accounts (EIP-1271, EIP-6492), and split them into r, s and v.',
    href: () => routeHref({ view: 'sign' }), roles: ['developer'],
  },
  {
    view: 'text', label: 'Text case', title: 'Convert text to each case',
    description: 'Convert text between camelCase, snake_case, kebab-case, title case and more, and checksum Ethereum addresses (EIP-55).',
    href: () => routeHref({ view: 'text' }), roles: ['developer'], group: 'utils',
  },
  {
    view: 'pool-address', label: 'Pool address', title: 'Sort tokens and compute Uniswap pool addresses and PoolIds',
    description: 'Sort two token addresses the way Uniswap orders them, compute the address of a Uniswap v3 pool from its factory, or the PoolId of a Uniswap v4 pool from its PoolKey.',
    href: () => routeHref({ view: 'pool-address' }), roles: ['developer'], group: 'address',
  },
  {
    view: 'compare', label: 'Compare', title: 'Compare two texts',
    description: 'Paste two texts and see which lines were added, removed or kept.',
    href: () => routeHref({ view: 'compare' }), roles: ['developer'], group: 'utils',
  },
  {
    view: 'calculator', label: 'Calculator', title: 'Calculate like a search box, with exact decimals',
    description: 'A calculator with exact decimals, hex and binary output, and Ethereum units such as wei, gwei and ether.',
    href: () => routeHref({ view: 'calculator' }), roles: ['developer'], group: 'utils',
  },
  {
    view: 'convert', label: 'Convert', title: 'Convert units of data and transfer time',
    description: 'Convert units of data (bytes, KiB, MiB) and transfer time, and Ethereum units such as wei to ether.',
    href: () => routeHref({ view: 'convert' }), roles: ['developer'], group: 'utils',
  },
  {
    view: 'epoch', label: 'Epoch', title: 'Convert Unix timestamps and dates',
    description: 'Convert Unix timestamps in seconds or milliseconds to dates in UTC and local time, and back.',
    href: () => routeHref({ view: 'epoch' }), roles: ['developer'], group: 'utils',
  },
  {
    view: 'hash', label: 'Hash', title: 'Hash text and get selectors and event topics',
    description: 'Hash text or hex with keccak256, sha256 and ripemd160, and get the 4-byte selector and event topic of a Solidity signature.',
    href: () => routeHref({ view: 'hash' }), roles: ['developer'], group: 'encode',
  },
  {
    view: 'abi-encode', label: 'ABI encoder', title: 'ABI-encode and decode values by type',
    description: 'Encode values by their Solidity types like abi.encode and abi.encodePacked, or decode ABI data by a list of types, without an ABI.',
    href: () => routeHref({ view: 'abi-encode' }), roles: ['developer'], group: 'encode',
  },
  {
    view: 'hex', label: 'Hex / bytes', title: 'Convert between hex, numbers, text and bytes',
    description: 'Convert bytes between hex, a number, UTF-8 text, a byte array and bytes32, and slice or pad them.',
    href: () => routeHref({ view: 'hex' }), roles: ['developer'], group: 'encode',
  },
  {
    view: 'raw-tx', label: 'Raw transaction', title: 'Decode a raw signed transaction',
    description: 'Read a serialized Ethereum transaction of any type into its fields, and recover its hash and the address that signed it.',
    href: () => routeHref({ view: 'raw-tx' }), roles: ['developer'], group: 'encode',
  },
  {
    view: 'create-address', label: 'Contract address', title: 'Compute CREATE and CREATE2 contract addresses',
    description: 'Compute the address a contract will be deployed at, from the deployer and nonce (CREATE) or from a salt and the init code (CREATE2).',
    href: () => routeHref({ view: 'create-address' }), roles: ['developer'], group: 'address',
  },
  {
    view: 'storage-slot', label: 'Storage slot', title: 'Compute and read storage slots',
    description: 'Compute the storage slot of a mapping entry, an array element, an ERC-1967 proxy slot or an EIP-7201 namespace, and read it from a contract.',
    href: () => routeHref({ view: 'storage-slot' }), roles: ['developer'], group: 'address',
  },
  {
    view: 'merkle', label: 'Merkle tree', title: 'Build Merkle trees and proofs',
    description: 'Build a Merkle tree for an allowlist or airdrop like OpenZeppelin StandardMerkleTree, get the proof of each leaf, and verify proofs.',
    href: () => routeHref({ view: 'merkle' }), roles: ['developer'], group: 'address',
  },
  {
    view: 'ens', label: 'ENS', title: 'Resolve ENS names and addresses',
    description: 'Resolve an ENS name to its address, avatar and text records, or find the primary ENS name of an address, read from Ethereum mainnet.',
    href: () => routeHref({ view: 'ens' }), roles: ['developer'], group: 'address',
  },
  {
    view: 'gas', label: 'Gas tracker', title: 'Track gas fees',
    description: 'See the base fee and the priority fee to offer for a slow, normal or fast transaction on each network, and what a transaction would cost.',
    href: () => routeHref({ view: 'gas' }), roles: ['developer'], group: 'utils',
  },
  {
    view: 'chain-sync', label: 'Chain sync', title: 'Check that currentBlock is synced on each chain',
    description: 'Paste chain documents copied from MongoDB and see, for each chain, how far currentBlock is behind the newest block its RPCs report and whether it is synced.',
    href: () => routeHref({ view: 'chain-sync' }), roles: ['developer'], group: 'utils',
  },
]

/** The pages that configure the app, listed in the Settings menu rather than the header. */
export const SETTINGS_PAGES: readonly Tool[] = [
  {
    view: 'abis', label: 'ABIs', title: 'ABI library',
    description: 'The ABIs and contract aliases saved in this browser.',
    href: () => routeHref({ view: 'abis' }), noindex: true,
  },
  {
    view: 'addresses', label: 'Address book', title: 'Address book',
    description: 'The addresses labelled and highlighted in this browser.',
    href: () => routeHref({ view: 'addresses' }), noindex: true,
  },
  {
    view: 'rpc', label: 'RPC', title: 'RPC settings',
    description: 'The RPC endpoints the app reads from, per network, kept in this browser.',
    href: () => routeHref({ view: 'rpc' }), noindex: true,
  },
]

/** Every tool and settings page, used for page titles. */
export const ALL_TOOLS: readonly Tool[] = [...TOOLS, ...SETTINGS_PAGES]

/** The tool or settings page a route belongs to. */
export const toolOf = (view: Route['view']): Tool | undefined =>
  ALL_TOOLS.find((t) => t.view === view || t.views?.includes(view))

/** The search metadata of a page: the browser tab title (e.g. "Transaction · 4tex"), its description, and whether search engines may list it. */
export const pageSeo = (view: Route['view']): { title: string; description: string; noindex: boolean } => {
  const tool = toolOf(view)
  if (!tool) return { title: APP_NAME, description: t(HOME_DESCRIPTION), noindex: false }
  return {
    title: `${t(tool.pageTitles?.[view] ?? tool.title)} · ${APP_NAME}`,
    description: t(tool.description),
    noindex: Boolean(tool.noindex),
  }
}
