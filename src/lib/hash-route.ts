import { useEffect, useState } from 'react'
import { getAddress, isAddress, type Address, type Hex } from 'viem'
import { V4_BY_ID } from '../v4/chains'
import { parseTxHash } from '../explorer/load-tx'

/** `#/` is the home page with every tool; `#/swap` is the swap page; `#/tx/<hash>?chain=<id>` opens a transaction; `#/address/<address>?chain=<id>` opens an address or contract; `#/decode` is the decoder; `#/bridge` is the Wallet Connect bridge; `#/abis` is the ABI library; `#/addresses` is the address book; `#/rpc` is the RPC settings. */
export type Route =
  | { view: 'home' } | { view: 'swap' } | { view: 'tx'; hash?: Hex; chainId?: number } | { view: 'address'; address?: Address; chainId?: number }
  | { view: 'decode' } | { view: 'bridge' } | { view: 'abis' } | { view: 'addresses' } | { view: 'rpc' }

/** A configured chain id from the `chain` query parameter. */
function chainParam(query: string): number | undefined {
  const chain = Number(new URLSearchParams(query).get('chain'))
  return Number.isInteger(chain) && V4_BY_ID.has(chain) ? chain : undefined
}

export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#/, '').split('?')
  const parts = path.split('/').filter(Boolean)
  if (parts.length === 0) return { view: 'home' }
  if (parts[0] === 'swap') return { view: 'swap' }
  if (parts[0] === 'decode') return { view: 'decode' }
  if (parts[0] === 'bridge') return { view: 'bridge' }
  if (parts[0] === 'abis') return { view: 'abis' }
  if (parts[0] === 'addresses') return { view: 'addresses' }
  if (parts[0] === 'rpc') return { view: 'rpc' }
  if (parts[0] === 'address') {
    return { view: 'address', address: parts[1] && isAddress(parts[1], { strict: false }) ? getAddress(parts[1]) : undefined, chainId: chainParam(query) }
  }
  if (parts[0] !== 'tx') return { view: 'home' }
  return { view: 'tx', hash: parts[1] ? parseTxHash(parts[1]) : undefined, chainId: chainParam(query) }
}

export function routeHref(route: Route): string {
  if (route.view === 'home') return '#/'
  if (route.view === 'swap') return '#/swap'
  if (route.view === 'decode') return '#/decode'
  if (route.view === 'bridge') return '#/bridge'
  if (route.view === 'abis') return '#/abis'
  if (route.view === 'addresses') return '#/addresses'
  if (route.view === 'rpc') return '#/rpc'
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
