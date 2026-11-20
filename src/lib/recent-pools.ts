import type { PoolKey } from '../v4/pool-key'
import type { PoolVersion } from '../pools/pool-ref'

/**
 * A remembered pool. v4 entries keep their PoolKey (no lookup needed to reopen); v2/v3 entries keep the
 * pool address and are re-detected. Entries saved before v2/v3 support have only `key` and are v4.
 */
export type RecentPool = { label: string; version?: PoolVersion; id?: string; key?: PoolKey }

/** How many recent pools are kept and shown. */
export const MAX_RECENT_POOLS = 5
const storageKey = (chainId: number) => `v4-recent-pools:${chainId}`

export const recentPoolId = (p: RecentPool) => (p.id ?? JSON.stringify(p.key)).toLowerCase()

export function loadRecentPools(chainId: number): RecentPool[] {
  try {
    const raw = localStorage.getItem(storageKey(chainId))
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as RecentPool[]).filter((p) => p && (p.key || p.id)).slice(0, MAX_RECENT_POOLS) : []
  } catch {
    return []
  }
}

export function saveRecentPool(chainId: number, pool: RecentPool): RecentPool[] {
  const next = [pool, ...loadRecentPools(chainId).filter((p) => recentPoolId(p) !== recentPoolId(pool))].slice(0, MAX_RECENT_POOLS)
  try {
    localStorage.setItem(storageKey(chainId), JSON.stringify(next))
  } catch {
    // Storage can be unavailable (private mode, blocked site data); the list then lives only in memory.
  }
  return next
}
