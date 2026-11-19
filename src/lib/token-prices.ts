import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { zeroAddress, type Address } from 'viem'
import { V4_BY_ID } from '../v4/chains'

const WALLET_API = 'https://wallet-api.pantograph.app'
/** Prices older than this are asked for again while a component shows them. */
const PRICE_MS = 60_000
/** Requests made within this window (one render pass of a page) go out together, one call per chain. */
const BATCH_MS = 20

type ApiToken = { address: string; price?: string; price_change_percentage_24h?: number }

export type TokenPrice = { usd: number; change24h?: number }

/**
 * USD prices of the given tokens on one chain. The API lists the native currency with an empty address, so it is
 * keyed by the zero address here. Tokens it has no price for are left out.
 */
export async function fetchTokenPrices(chainId: number, addresses: Address[]): Promise<Map<string, TokenPrice>> {
  const prices = new Map<string, TokenPrice>()
  if (addresses.length === 0) return prices
  const list = addresses.map((a) => a.toLowerCase()).join(',')
  const res = await fetch(`${WALLET_API}/keyrings/tokens/all/${chainId}?addresses=${list}`)
  if (!res.ok) throw new Error(`Token price request failed: ${res.status}`)
  const body = (await res.json()) as { items?: ApiToken[] }
  for (const item of body.items ?? []) {
    const usd = Number(item.price)
    if (!Number.isFinite(usd) || usd <= 0) continue
    prices.set(item.address ? item.address.toLowerCase() : zeroAddress, { usd, change24h: item.price_change_percentage_24h })
  }
  return prices
}

// The store: one entry per chain and token, shared by every component on the page.
type Entry = { price?: TokenPrice; at: number }
const entries = new Map<string, Entry>()
const wanted = new Map<string, number>() // key -> number of components showing it
const queued = new Map<number, Set<string>>() // chain -> addresses waiting for the next batch
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined
let refresher: ReturnType<typeof setInterval> | undefined

/**
 * The token whose price stands for this one: the chain's wrapped native token (WETH) is always worth exactly one
 * native coin, so it takes the native price instead of a quote of its own that can differ by a little.
 */
export function priceAddress(chainId: number, address: Address): Address {
  const wrapped = V4_BY_ID.get(chainId)?.wrappedNative
  return wrapped && address.toLowerCase() === wrapped.toLowerCase() ? zeroAddress : address
}

const keyOf = (chainId: number, address: Address) => `${chainId}:${priceAddress(chainId, address).toLowerCase()}`
const notify = () => listeners.forEach((l) => l())

function flush() {
  timer = undefined
  const batches = [...queued]
  queued.clear()
  for (const [chainId, addresses] of batches) {
    const list = [...addresses]
    fetchTokenPrices(chainId, list as Address[]).then(
      (prices) => {
        const at = Date.now()
        for (const a of list) entries.set(`${chainId}:${a}`, { price: prices.get(a), at })
        notify()
      },
      () => {
        // A failed batch keeps the last prices and is asked for again on the next refresh.
      },
    )
  }
}

/** Asks for a token's price in the next batch, unless a fresh one is already known. */
function request(chainId: number, token: Address, force = false) {
  const address = priceAddress(chainId, token)
  const key = keyOf(chainId, address)
  const known = entries.get(key)
  if (!force && known && Date.now() - known.at < PRICE_MS) return
  let set = queued.get(chainId)
  if (!set) queued.set(chainId, (set = new Set()))
  set.add(address.toLowerCase())
  timer ??= setTimeout(flush, BATCH_MS)
}

/** Keeps the prices of the tokens being shown up to date, one request per chain every PRICE_MS. */
export function retain(chainId: number, address: Address) {
  const key = keyOf(chainId, address)
  wanted.set(key, (wanted.get(key) ?? 0) + 1)
  request(chainId, address)
  refresher ??= setInterval(() => {
    for (const k of wanted.keys()) {
      const [chain, addr] = k.split(':')
      request(Number(chain), addr as Address, true)
    }
  }, PRICE_MS)
}

export function release(chainId: number, address: Address) {
  const key = keyOf(chainId, address)
  const count = (wanted.get(key) ?? 1) - 1
  if (count > 0) wanted.set(key, count)
  else wanted.delete(key)
  if (wanted.size === 0 && refresher) {
    clearInterval(refresher)
    refresher = undefined
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * The USD price of one token, or undefined until it is known (or when the API has none). Every token shown on a
 * page is requested together, so the page makes one price call per chain instead of one per token.
 */
export function useTokenPrice(chainId: number, address?: Address): TokenPrice | undefined {
  useEffect(() => {
    if (!address) return
    retain(chainId, address)
    return () => release(chainId, address)
  }, [chainId, address])
  return useSyncExternalStore(subscribe, () => (address ? entries.get(keyOf(chainId, address))?.price : undefined))
}

/**
 * The USD prices of several tokens at once (lowercase address to price), for a total over them. A token whose
 * price is not known yet, or that the API has no price for, is missing from the map.
 */
export function useTokenPrices(chainId: number, addresses: readonly Address[]): Map<string, number> {
  const list = [...new Set(addresses.map((a) => a.toLowerCase()))].sort().join(',')
  useEffect(() => {
    const tokens = list ? (list.split(',') as Address[]) : []
    tokens.forEach((a) => retain(chainId, a))
    return () => tokens.forEach((a) => release(chainId, a))
  }, [chainId, list])
  // The snapshot is a string, so it stays equal while no price changes.
  const snapshot = useSyncExternalStore(subscribe, () =>
    list ? list.split(',').map((a) => entries.get(keyOf(chainId, a as Address))?.price?.usd ?? '').join('|') : '')
  return useMemo(() => {
    const prices = new Map<string, number>()
    const values = snapshot.split('|')
    list.split(',').forEach((a, i) => {
      if (a && values[i] !== '') prices.set(a, Number(values[i]))
    })
    return prices
  }, [list, snapshot])
}

/** A dollar amount: cents above one dollar, four significant digits below it. */
export const formatUsd = (value: number) =>
  new Intl.NumberFormat('en-US', value >= 1
    ? { style: 'currency', currency: 'USD' }
    : { style: 'currency', currency: 'USD', maximumSignificantDigits: 4 }).format(value)
