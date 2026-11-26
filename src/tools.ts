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
}

/** The features, in the header menu. */
export const TOOLS: readonly Tool[] = [
  {
    view: 'swap', label: 'Swap', title: 'Swap on exact pools',
    description: 'Swap into one exact Uniswap pool, or through a chain of pools mixing v2, v3 and v4: paste each v4 PoolId or v2/v3 pool address, check its state, and swap through the Universal Router.',
    href: () => routeHref({ view: 'swap' }), roles: ['trader'],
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
    description: 'Connect a dapp to your wallet over WalletConnect, or simulate the transactions of any address, without holding a key.',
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
    href: () => routeHref({ view: 'text' }), roles: ['developer'],
  },
  {
    view: 'pool-address', label: 'Pool address', title: 'Sort tokens and compute Uniswap pool addresses and PoolIds',
    description: 'Sort two token addresses the way Uniswap orders them, compute the address of a Uniswap v3 pool from its factory, or the PoolId of a Uniswap v4 pool from its PoolKey.',
    href: () => routeHref({ view: 'pool-address' }), roles: ['developer'],
  },
  {
    view: 'compare', label: 'Compare', title: 'Compare two texts',
    description: 'Paste two texts and see which lines were added, removed or kept.',
    href: () => routeHref({ view: 'compare' }), roles: ['developer'],
  },
  {
    view: 'calculator', label: 'Calculator', title: 'Calculate like a search box, with exact decimals',
    description: 'A calculator with exact decimals, hex and binary output, and Ethereum units such as wei, gwei and ether.',
    href: () => routeHref({ view: 'calculator' }), roles: ['developer'],
  },
  {
    view: 'convert', label: 'Convert', title: 'Convert units of data and transfer time',
    description: 'Convert units of data (bytes, KiB, MiB) and transfer time, and Ethereum units such as wei to ether.',
    href: () => routeHref({ view: 'convert' }), roles: ['developer'],
  },
  {
    view: 'epoch', label: 'Epoch', title: 'Convert Unix timestamps and dates',
    description: 'Convert Unix timestamps in seconds or milliseconds to dates in UTC and local time, and back.',
    href: () => routeHref({ view: 'epoch' }), roles: ['developer'],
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
