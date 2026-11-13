import type { PoolKey } from '../v4/pool-key'

export type RecentPool = { label: string; key: PoolKey }

const MAX = 20
const storageKey = (chainId: number) => `v4-recent-pools:${chainId}`

export function loadRecentPools(chainId: number): RecentPool[] {
  try {
    const raw = localStorage.getItem(storageKey(chainId))
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as RecentPool[]) : []
  } catch {
    return []
  }
}

export function saveRecentPool(chainId: number, pool: RecentPool): RecentPool[] {
  const same = (k: PoolKey) => JSON.stringify(k) === JSON.stringify(pool.key)
  const next = [pool, ...loadRecentPools(chainId).filter((p) => !same(p.key))].slice(0, MAX)
  try {
    localStorage.setItem(storageKey(chainId), JSON.stringify(next))
  } catch {
    // Storage can be unavailable (private mode, blocked site data); the list then lives only in memory.
  }
  return next
}
