import { useEffect, useState } from 'react'
import { getAddress, isAddress, type Address, type Hex } from 'viem'
import { V4_BY_ID } from '../v4/chains'
import { parseTxHash } from '../explorer/load-tx'

/** The decoder's typed input: `mode=event` for an event log, and `data`, `topics`, `eventData` for its fields. Empty fields are left out of the URL. */
export type DecodeQuery = { mode?: 'event'; data?: string; topics?: string; eventData?: string }

/** `#/` is the home page with every tool; `#/swap?pool=<id>&chain=<id>` is the swap page on a pool; `#/tx/<hash>?chain=<id>` opens a transaction; `#/address/<address>?chain=<id>` opens an address or contract; `#/decode?data=<hex>` is the decoder with its input; `#/bridge` is the Wallet Connect bridge; `#/abis` is the ABI library; `#/addresses` is the address book; `#/rpc` is the RPC settings. */
export type Route =
  | { view: 'home' } | { view: 'swap'; pool?: string; chainId?: number } | { view: 'tx'; hash?: Hex; chainId?: number } | { view: 'address'; address?: Address; chainId?: number }
  | { view: 'decode'; query?: DecodeQuery } | { view: 'bridge' } | { view: 'abis' } | { view: 'addresses' } | { view: 'rpc' } | { view: 'text' } | { view: 'epoch'; input?: string } | { view: 'calculator' } | { view: 'convert' } | { view: 'api' }

/** A configured chain id from the `chain` query parameter. */
function chainParam(query: string): number | undefined {
  const chain = Number(new URLSearchParams(query).get('chain'))
  return Number.isInteger(chain) && V4_BY_ID.has(chain) ? chain : undefined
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
  if (parts[0] === 'swap') return { view: 'swap', pool: new URLSearchParams(query).get('pool') || undefined, chainId: chainParam(query) }
  if (parts[0] === 'decode') return { view: 'decode', query: decodeParams(query) }
  if (parts[0] === 'bridge') return { view: 'bridge' }
  if (parts[0] === 'abis') return { view: 'abis' }
  if (parts[0] === 'addresses') return { view: 'addresses' }
  if (parts[0] === 'rpc') return { view: 'rpc' }
  if (parts[0] === 'text') return { view: 'text' }
  if (parts[0] === 'calculator') return { view: 'calculator' }
  if (parts[0] === 'convert') return { view: 'convert' }
  if (parts[0] === 'api') return { view: 'api' }
  if (parts[0] === 'epoch') return { view: 'epoch', input: new URLSearchParams(query).get('input') || undefined }
  if (parts[0] === 'address') {
    return { view: 'address', address: parts[1] && isAddress(parts[1], { strict: false }) ? getAddress(parts[1]) : undefined, chainId: chainParam(query) }
  }
  if (parts[0] !== 'tx') return { view: 'home' }
  return { view: 'tx', hash: parts[1] ? parseTxHash(parts[1]) : undefined, chainId: chainParam(query) }
}

export function routeHref(route: Route): string {
  if (route.view === 'home') return '#/'
  if (route.view === 'swap') {
    const params = new URLSearchParams()
    if (route.pool) params.set('pool', route.pool)
    if (route.chainId) params.set('chain', String(route.chainId))
    const text = params.toString()
    return `#/swap${text ? `?${text}` : ''}`
  }
  if (route.view === 'decode') return `#/decode${decodeQueryString(route.query)}`
  if (route.view === 'bridge') return '#/bridge'
  if (route.view === 'abis') return '#/abis'
  if (route.view === 'addresses') return '#/addresses'
  if (route.view === 'rpc') return '#/rpc'
  if (route.view === 'text') return '#/text'
  if (route.view === 'calculator') return '#/calculator'
  if (route.view === 'convert') return '#/convert'
  if (route.view === 'api') return '#/api'
  if (route.view === 'epoch') return `#/epoch${route.input ? `?${new URLSearchParams({ input: route.input })}` : ''}`
  const query = route.chainId ? `?chain=${route.chainId}` : ''
  if (route.view === 'address') return `#/address${route.address ? `/${route.address.toLowerCase()}` : ''}${query}`
  return `#/tx${route.hash ? `/${route.hash}` : ''}${query}`
}

export const txHref = (hash: Hex, chainId: number) => routeHref({ view: 'tx', hash, chainId })
export const addressHref = (address: Address, chainId: number) => routeHref({ view: 'address', address, chainId })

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
