import { useEffect, useState } from 'react'
import { getAddress, isAddress, type Address, type Hex } from 'viem'
import { V4_BY_ID } from '../v4/chains'
import { parseTxHash } from '../explorer/load-tx'
import { parseSimulationQuery, writeSimulationQuery, type SimulationQuery } from './simulation-query'

/** The decoder's typed input: `mode=event` for an event log, and `data`, `topics`, `eventData` for its fields. Empty fields are left out of the URL. */
/**
 * The converter's state: the units of the two boxes, the value typed, and `in: 'b'` when it was typed in the
 * second box.
 */
export type ConvertQuery = { from?: string; to?: string; value?: string; in?: 'b' }
export type DecodeQuery = { mode?: 'event'; data?: string; topics?: string; eventData?: string }
/** The sections of a transaction page; `overview` is the default and is left out of the URL. */
export const TX_TABS = ['overview', 'flow', 'logs', 'trace', 'abi'] as const
export type TxTab = (typeof TX_TABS)[number]
/** The modes of an address page; `read` is the default and is left out of the URL. */
export const ADDRESS_TABS = ['read', 'write', 'simulate'] as const
export type AddressTab = (typeof ADDRESS_TABS)[number]
/** The sections of an address page; `transactions` is the default and is left out of the URL. */
export const ADDRESS_SECTIONS = ['transactions', 'contract'] as const
export type AddressSection = (typeof ADDRESS_SECTIONS)[number]
/** The ways the bridge connects a dapp; `walletconnect` is the default and is left out of the URL. */
export const BRIDGE_TABS = ['walletconnect', 'iframe'] as const
export type BridgeTab = (typeof BRIDGE_TABS)[number]

/** The tabs of the signatures tool; `message` is the default and is left out of the URL. */
export const SIGN_TABS = ['message', 'typed', 'verify', 'recover', 'split'] as const
export type SignTab = (typeof SIGN_TABS)[number]
/** The input of the signatures tool's open tab, as query parameters by name. Empty values are left out of the URL. */
export type SignQuery = Readonly<Record<string, string>>
/** The utility tools whose input is kept in the URL as plain query parameters: `#/<view>?<name>=<value>…`. */
export const INPUT_TOOL_VIEWS = ['hash', 'abi-encode', 'hex', 'raw-tx', 'create-address', 'storage-slot', 'merkle', 'ens', 'gas'] as const
export type InputToolView = (typeof INPUT_TOOL_VIEWS)[number]
/** The input of a utility tool, by parameter name. Empty values are left out of the URL. */
export type ToolQuery = Readonly<Record<string, string>>

/** `#/` is the home page with every tool; `#/swap?pool=<id>&chain=<id>` is the swap page on a pool, `#/swap?pools=<id>,<id>&chain=<id>` on a chain of pools in order (old `#/multihop` links open it too); `#/smart-swap?chain=<id>&in=<token>&out=<token>` routes between two tokens through the pool whitelist; `#/tx/<hash>?chain=<id>` opens a transaction; `#/address/<address>?chain=<id>` opens an address or contract; `#/nft/<contract>/<tokenId>?chain=<id>` opens one NFT; `#/decode?data=<hex>` is the decoder with its input; `#/bridge` is the Wallet Connect bridge; `#/abis` is the ABI library; `#/addresses` is the address book; `#/rpc` is the RPC settings; `#/pool-address` sorts token addresses and computes Uniswap v3 pool addresses and v4 PoolIds; `#/chain-sync` checks pasted chain documents against their chains; `#/simulation?chain=<id>&to=<address>&data=<hex>&block=<n>…` shows a simulated call as a transaction. */
export type Route =
  | { view: 'home' } | { view: 'swap'; pools?: readonly string[]; chainId?: number } | { view: 'smart-swap'; chainId?: number; tokenIn?: Address; tokenOut?: Address } | { view: 'tx'; hash?: Hex; chainId?: number; tab?: TxTab } | { view: 'address'; address?: Address; chainId?: number; tab?: AddressTab; section?: AddressSection }
  | { view: 'nft'; contract?: Address; tokenId?: bigint; chainId?: number }
  | { view: 'decode'; query?: DecodeQuery } | { view: 'bridge'; tab?: BridgeTab } | { view: 'abis' } | { view: 'addresses' } | { view: 'rpc' } | { view: 'text' } | { view: 'epoch'; input?: string } | { view: 'calculator' } | { view: 'convert'; query?: ConvertQuery } | { view: 'simulate' } | { view: 'compare' } | { view: 'sign'; tab?: SignTab; query?: SignQuery } | { view: 'pool-address' } | { view: 'chain-sync' }
  | { view: 'simulation'; sim?: SimulationQuery; chainId?: number; tab?: TxTab }
  | { [V in InputToolView]: { view: V; query?: ToolQuery } }[InputToolView]

const isInputToolView = (view: string): view is InputToolView => (INPUT_TOOL_VIEWS as readonly string[]).includes(view)
/** A route that opens one of the utility tools in `INPUT_TOOL_VIEWS`. */
export type InputToolRoute = Extract<Route, { view: InputToolView }>
export const isInputToolRoute = (route: Route): route is InputToolRoute => isInputToolView(route.view)

/** A utility tool's input from its query string; undefined when every value is empty. */
export function toolQuery(query: string): ToolQuery | undefined {
  const input = Object.fromEntries([...new URLSearchParams(query)].filter(([, v]) => v))
  return Object.keys(input).length ? input : undefined
}

/** The query string of a utility tool's input, without empty values; empty when there is none. */
export function toolQueryString(query?: ToolQuery): string {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query ?? {})) if (v) params.set(k, v)
  const text = params.toString()
  return text ? `?${text}` : ''
}

/** A configured chain id from the `chain` query parameter. */
function chainParam(query: string): number | undefined {
  const chain = Number(new URLSearchParams(query).get('chain'))
  return Number.isInteger(chain) && V4_BY_ID.has(chain) ? chain : undefined
}

/** The tab named by the `tab` query parameter (or `name`), or undefined when it is missing or not one of `tabs`. */
function tabParam<T extends string>(query: string, tabs: readonly T[], name = 'tab'): T | undefined {
  const tab = new URLSearchParams(query).get(name)
  return tabs.find((t) => t === tab)
}

/** The decoder's input from its query parameters; undefined when none is given. */
function decodeParams(query: string): DecodeQuery | undefined {
  const params = new URLSearchParams(query)
  const out: DecodeQuery = {}
  if (params.get('mode') === 'event') out.mode = 'event'
  for (const key of ['data', 'topics', 'eventData'] as const) {
    const value = params.get(key)
    if (value) out[key] = value
  }
  return Object.keys(out).length ? out : undefined
}

/** The query string of the decoder's input, empty when there is none. */
function decodeQueryString(query?: DecodeQuery): string {
  const params = new URLSearchParams()
  if (query?.mode === 'event') params.set('mode', 'event')
  for (const key of ['data', 'topics', 'eventData'] as const) {
    if (query?.[key]) params.set(key, query[key])
  }
  const text = params.toString()
  return text ? `?${text}` : ''
}

export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#/, '').split('?')
  const parts = path.split('/').filter(Boolean)
  if (parts.length === 0) return { view: 'home' }
  if (parts[0] === 'swap' || parts[0] === 'multihop') {
    const params = new URLSearchParams(query)
    const pools = (params.get('pools') ?? params.get('pool') ?? '').split(',').map((p) => p.trim()).filter(Boolean)
    return { view: 'swap', pools: pools.length ? pools : undefined, chainId: chainParam(query) }
  }
  if (parts[0] === 'smart-swap') {
    const params = new URLSearchParams(query)
    const token = (key: string) => {
      const v = params.get(key)?.trim()
      return v && isAddress(v, { strict: false }) ? getAddress(v) : undefined
    }
    return { view: 'smart-swap', chainId: chainParam(query), tokenIn: token('in'), tokenOut: token('out') }
  }
  if (parts[0] === 'decode') return { view: 'decode', query: decodeParams(query) }
  if (parts[0] === 'bridge') return { view: 'bridge', tab: tabParam(query, BRIDGE_TABS) }
  if (parts[0] === 'abis') return { view: 'abis' }
  if (parts[0] === 'addresses') return { view: 'addresses' }
  if (parts[0] === 'rpc') return { view: 'rpc' }
  if (parts[0] === 'text') return { view: 'text' }
  if (parts[0] === 'calculator') return { view: 'calculator' }
  if (parts[0] === 'simulate') return { view: 'simulate' }
  if (parts[0] === 'compare') return { view: 'compare' }
  if (parts[0] === 'sign') {
    const input = Object.fromEntries([...new URLSearchParams(query)].filter(([k, v]) => k !== 'tab' && v))
    return { view: 'sign', tab: tabParam(query, SIGN_TABS), query: Object.keys(input).length ? input : undefined }
  }
  if (parts[0] === 'convert') {
    const params = new URLSearchParams(query)
    const q: ConvertQuery = {}
    for (const key of ['from', 'to', 'value'] as const) {
      const v = params.get(key)
      if (v) q[key] = v
    }
    if (params.get('in') === 'b') q.in = 'b'
    return Object.keys(q).length ? { view: 'convert', query: q } : { view: 'convert' }
  }
  if (parts[0] === 'pool-address') return { view: 'pool-address' }
  // Its input holds RPC URLs with API keys, so it is never read from or written to the link.
  if (parts[0] === 'chain-sync') return { view: 'chain-sync' }
  if (isInputToolView(parts[0])) return { view: parts[0], query: toolQuery(query) }
  if (parts[0] === 'simulation') {
    return { view: 'simulation', sim: parseSimulationQuery(new URLSearchParams(query)), chainId: chainParam(query), tab: tabParam(query, TX_TABS) }
  }
  if (parts[0] === 'epoch') return { view: 'epoch', input: new URLSearchParams(query).get('input') || undefined }
  // The explorer: one address or transaction hash, read from the same route. A bare `#/explorer` is the explorer home.
  if (parts[0] === 'explorer') {
    const target = parts[1] ?? ''
    const hash = parseTxHash(target)
    if (hash) return { view: 'tx', hash, chainId: chainParam(query), tab: tabParam(query, TX_TABS) }
    return {
      view: 'address', address: isAddress(target, { strict: false }) ? getAddress(target) : undefined,
      chainId: chainParam(query), tab: tabParam(query, ADDRESS_TABS), section: tabParam(query, ADDRESS_SECTIONS, 'section'),
    }
  }
  // Links from before the explorer route: App moves them to `#/explorer/...`.
  if (parts[0] === 'address') {
    return { view: 'address', address: parts[1] && isAddress(parts[1], { strict: false }) ? getAddress(parts[1]) : undefined, chainId: chainParam(query), tab: tabParam(query, ADDRESS_TABS), section: tabParam(query, ADDRESS_SECTIONS, 'section') }
  }
  if (parts[0] === 'nft') {
    const contract = parts[1] && isAddress(parts[1], { strict: false }) ? getAddress(parts[1]) : undefined
    return { view: 'nft', contract, tokenId: parts[2] && /^\d{1,78}$/.test(parts[2]) ? BigInt(parts[2]) : undefined, chainId: chainParam(query) }
  }
  if (parts[0] !== 'tx') return { view: 'home' }
  return { view: 'tx', hash: parts[1] ? parseTxHash(parts[1]) : undefined, chainId: chainParam(query), tab: tabParam(query, TX_TABS) }
}

export function routeHref(route: Route): string {
  if (route.view === 'home') return '#/'
  if (route.view === 'swap') {
    // One pool keeps the short `pool=` form; a chain of pools is `pools=` in order, commas left readable.
    const params = new URLSearchParams()
    if (route.pools?.length === 1) params.set('pool', route.pools[0])
    if (route.pools && route.pools.length > 1) params.set('pools', route.pools.join(','))
    if (route.chainId) params.set('chain', String(route.chainId))
    const text = params.toString().replace(/%2C/g, ',')
    return `#/swap${text ? `?${text}` : ''}`
  }
  if (route.view === 'smart-swap') {
    const params = new URLSearchParams()
    if (route.chainId) params.set('chain', String(route.chainId))
    if (route.tokenIn) params.set('in', route.tokenIn)
    if (route.tokenOut) params.set('out', route.tokenOut)
    const text = params.toString()
    return `#/smart-swap${text ? `?${text}` : ''}`
  }
  if (route.view === 'decode') return `#/decode${decodeQueryString(route.query)}`
  if (route.view === 'bridge') return route.tab === 'iframe' ? '#/bridge?tab=iframe' : '#/bridge'
  if (route.view === 'abis') return '#/abis'
  if (route.view === 'addresses') return '#/addresses'
  if (route.view === 'rpc') return '#/rpc'
  if (route.view === 'text') return '#/text'
  if (route.view === 'calculator') return '#/calculator'
  if (route.view === 'simulate') return '#/simulate'
  if (route.view === 'compare') return '#/compare'
  if (route.view === 'sign') {
    const params = new URLSearchParams()
    if (route.tab && route.tab !== 'message') params.set('tab', route.tab)
    for (const [k, v] of Object.entries(route.query ?? {})) if (v) params.set(k, v)
    const text = params.toString()
    return text ? `#/sign?${text}` : '#/sign'
  }
  if (route.view === 'convert') {
    const params = new URLSearchParams()
    for (const key of ['from', 'to', 'value', 'in'] as const) if (route.query?.[key]) params.set(key, route.query[key]!)
    const qs = params.toString()
    return `#/convert${qs ? `?${qs}` : ''}`
  }
  if (route.view === 'pool-address') return '#/pool-address'
  if (route.view === 'chain-sync') return '#/chain-sync'
  if (isInputToolRoute(route)) return `#/${route.view}${toolQueryString(route.query)}`
  if (route.view === 'simulation') {
    const params = new URLSearchParams()
    if (route.chainId) params.set('chain', String(route.chainId))
    if (route.sim) writeSimulationQuery(params, route.sim)
    if (route.tab && route.tab !== 'overview') params.set('tab', route.tab)
    const text = params.toString()
    return `#/simulation${text ? `?${text}` : ''}`
  }
  if (route.view === 'epoch') return `#/epoch${route.input ? `?${new URLSearchParams({ input: route.input })}` : ''}`
  const params = new URLSearchParams()
  if (route.chainId) params.set('chain', String(route.chainId))
  if (route.view === 'address' && route.tab && route.tab !== 'read') params.set('tab', route.tab)
  if (route.view === 'address' && route.section && route.section !== 'transactions') params.set('section', route.section)
  if (route.view === 'tx' && route.tab && route.tab !== 'overview') params.set('tab', route.tab)
  const text = params.toString()
  const query = text ? `?${text}` : ''
  if (route.view === 'address') return `#/explorer${route.address ? `/${route.address.toLowerCase()}` : ''}${query}`
  if (route.view === 'nft') {
    return `#/nft${route.contract ? `/${route.contract.toLowerCase()}${route.tokenId !== undefined ? `/${route.tokenId}` : ''}` : ''}${query}`
  }
  return `#/explorer${route.hash ? `/${route.hash}` : ''}${query}`
}

export const txHref = (hash: Hex, chainId: number) => routeHref({ view: 'tx', hash, chainId })
export const addressHref = (address: Address, chainId: number) => routeHref({ view: 'address', address, chainId })
export const nftHref = (contract: Address, tokenId: bigint, chainId: number) => routeHref({ view: 'nft', contract, tokenId, chainId })

export function navigate(route: Route, { replace = false } = {}) {
  const href = routeHref(route)
  if (window.location.hash === href) return
  if (replace) {
    window.history.replaceState(null, '', href)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  } else {
    window.location.hash = href
  }
}

/** The current route, following `hashchange`. */
export function useHashRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash))
  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash))
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
  return route
}
