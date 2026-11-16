import { useSyncExternalStore } from 'react'
import { getAddress, type Address } from 'viem'

// Contract names learned from public sources (Sourcify, Blockscout, Etherscan, a token's own `name()`),
// kept in this browser so a contract is looked up once and then labelled everywhere without a request.
const PREFIX = 'contract-name:'
const DAY = 24 * 60 * 60 * 1000
/** A name found for a verified contract rarely changes. */
const TTL_FOUND = 30 * DAY
/** "No name" is asked again after a day, so a contract verified later gets its name soon. */
const TTL_MISS = 1 * DAY
/** Oldest entries are dropped beyond this many, so the cache cannot fill the browser's storage. */
const MAX_ENTRIES = 1500
const PRUNE_TO = 1200

export type NameRecord = {
  /** The contract's own name, e.g. "FiatTokenProxy". */
  name?: string
  /** For a proxy: the implementation and its name, e.g. "FiatTokenV2_2". */
  implementation?: Address
  implementationName?: string
  /** Where the name came from: an explorer's name, or `token` for an ERC-20's `name()`. */
  source?: string
  /** An ERC-20 `name()` call was already tried for this address. */
  tokenChecked?: boolean
  /** Milliseconds since the epoch when it was learned. */
  at: number
}

const key = (chainId: number, address: string) => `${PREFIX}${chainId}:${address.toLowerCase()}`

let version = 0
const listeners = new Set<() => void>()
const notify = () => { version++; listeners.forEach((l) => l()) }
export const getNamesVersion = () => version
export function subscribeNames(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
/** Re-renders the caller when a name is learned, here or in another tab. */
export const useNamesVersion = () => useSyncExternalStore(subscribeNames, getNamesVersion)
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === null || e.key.startsWith(PREFIX)) notify() })
}

function parseRecord(raw: string): NameRecord | undefined {
  try {
    const r = JSON.parse(raw) as NameRecord | null
    return r && typeof r === 'object' && typeof r.at === 'number' ? r : undefined
  } catch {
    return undefined
  }
}

// Parsing is redone only when the stored text changes.
const parsed = new Map<string, { raw: string; rec: NameRecord | undefined }>()

/** What is remembered for an address, if still fresh. A record without a name means "looked up, none found". */
export function readName(chainId: number, address: Address | string): NameRecord | undefined {
  const k = key(chainId, address)
  let raw: string | null
  try {
    raw = localStorage.getItem(k)
  } catch {
    return undefined
  }
  if (!raw) return undefined
  let hit = parsed.get(k)
  if (!hit || hit.raw !== raw) {
    hit = { raw, rec: parseRecord(raw) }
    parsed.set(k, hit)
  }
  const rec = hit.rec
  if (!rec) return undefined
  const ttl = rec.name || rec.implementationName ? TTL_FOUND : TTL_MISS
  return Date.now() - rec.at > ttl ? undefined : rec
}

let writes = 0

function prune() {
  try {
    const entries: { k: string; at: number }[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k?.startsWith(PREFIX)) continue
      entries.push({ k, at: parseRecord(localStorage.getItem(k) ?? '')?.at ?? 0 })
    }
    if (entries.length <= MAX_ENTRIES) return
    entries.sort((a, b) => a.at - b.at)
    for (const e of entries.slice(0, entries.length - PRUNE_TO)) localStorage.removeItem(e.k)
  } catch {
    // Storage unavailable: nothing to prune.
  }
}

/** Remembers what was learned about an address (replacing the previous record). */
export function saveName(chainId: number, address: Address | string, info: Omit<NameRecord, 'at'>) {
  try {
    localStorage.setItem(key(chainId, address), JSON.stringify({ ...info, at: Date.now() } satisfies NameRecord))
    if (++writes % 50 === 0) prune()
  } catch {
    // Storage full or unavailable: the name is simply not kept.
  }
  notify()
}

/** Forgets what is remembered for these addresses, so the next lookup asks the sources again. */
export function forgetNames(chainId: number, addresses: readonly (Address | string)[]) {
  try {
    for (const a of addresses) localStorage.removeItem(key(chainId, a))
  } catch {
    // Storage unavailable: nothing to forget.
  }
  notify()
}

/** "FiatTokenProxy → FiatTokenV2_2" for a proxy, the name alone otherwise; undefined when none is known. */
export function nameLabel(rec: NameRecord | undefined): string | undefined {
  if (!rec) return undefined
  if (rec.name && rec.implementationName && rec.implementationName !== rec.name) return `${rec.name} → ${rec.implementationName}`
  if (rec.name) return rec.name
  return rec.implementationName ? `Proxy → ${rec.implementationName}` : undefined
}

export const SOURCE_TITLE: Record<string, string> = {
  sourcify: 'Sourcify', blockscout: 'Blockscout', etherscan: 'Etherscan', token: "the token's own name()",
}

/** Checksummed, so the same address is never stored twice under different spellings. */
export const normalizeAddress = (address: string): Address => getAddress(address.toLowerCase())
