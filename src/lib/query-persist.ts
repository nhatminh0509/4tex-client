import { dehydrate, hydrate, type DehydratedState, type Query, type QueryClient } from '@tanstack/react-query'
import { TX_CACHE_MS } from '../explorer/load-tx'
import type { KV } from './idb-kv'

// What the transaction page (and the simulated transaction page) has loaded is kept in IndexedDB, so a reload
// within the cache time shows it at once instead of asking the RPC and the explorers again. Only these query
// kinds are kept: the others (quotes, pool state, wallet data) must always be live.
const RECORD_KEY = 'react-query'
const PERSISTED_KINDS = new Set([
  'tx', 'trace-raw', 'trace', 'latest-block', 'nested-abi', 'nested-signature',
  'sim-tx', 'sim-trace-raw', 'sim-trace',
])

type StoredRecord = { buster: string; savedAt: number; state: DehydratedState }

const kindOf = (queryKey: readonly unknown[]) => (typeof queryKey[0] === 'string' ? queryKey[0] : undefined)
export const isPersistedKind = (queryKey: readonly unknown[]) => PERSISTED_KINDS.has(kindOf(queryKey) ?? '')

/**
 * Whether a loaded query is worth keeping across a reload: a successful result of a persisted kind that is
 * not older than the cache time. A transaction still pending, a trace that failed, or anything else that has
 * to be asked again is not kept.
 */
export function isPersistable(query: Pick<Query, 'queryKey' | 'state'>, now = Date.now()): boolean {
  const kind = kindOf(query.queryKey)
  if (!kind || !PERSISTED_KINDS.has(kind) || query.state.status !== 'success') return false
  if (now - query.state.dataUpdatedAt > TX_CACHE_MS) return false
  const data = query.state.data as { loaded?: { kind?: string }; status?: string } | undefined
  if (kind === 'tx' || kind === 'sim-tx') return data?.loaded?.kind === 'mined'
  if (kind === 'trace-raw' || kind === 'sim-trace-raw') return data?.status === 'ok' || data?.status === 'unsupported'
  if (kind === 'trace' || kind === 'sim-trace') return data?.status === 'ok'
  return true
}

/** Writes the fresh, persistable queries (replacing what was stored). `buster` ties the record to one build. */
export async function saveQueryCache(queryClient: QueryClient, kv: KV, buster: string, now = Date.now()): Promise<void> {
  const state = dehydrate(queryClient, { shouldDehydrateQuery: (q) => isPersistable(q, now) })
  await kv.set(RECORD_KEY, { buster, savedAt: now, state } satisfies StoredRecord)
}

/**
 * Loads what `saveQueryCache` stored into the client, skipping a record from another build and anything
 * older than the cache time. Returns how many queries were restored; never throws.
 */
export async function restoreQueryCache(queryClient: QueryClient, kv: KV, buster: string, now = Date.now()): Promise<number> {
  try {
    const record = (await kv.get(RECORD_KEY)) as StoredRecord | undefined
    if (!record || record.buster !== buster || !Array.isArray(record.state?.queries)) return 0
    const queries = record.state.queries.filter(
      (q) => isPersistedKind(q.queryKey) && now - q.state.dataUpdatedAt <= TX_CACHE_MS && q.state.status === 'success',
    )
    hydrate(queryClient, { mutations: [], queries })
    return queries.length
  } catch {
    return 0
  }
}

/**
 * Keeps the stored copy up to date as persisted queries change (a short delay batches bursts), and writes
 * once more when the page is being left. Returns a function that stops it.
 */
export function startQueryCachePersist(queryClient: QueryClient, kv: KV, buster: string, delayMs = 500): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const flush = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    saveQueryCache(queryClient, kv, buster).catch(() => {
      // Storage full or unavailable: the page simply is not cached across reloads.
    })
  }
  const stopListening = queryClient.getQueryCache().subscribe((event) => {
    if (timer === undefined && isPersistedKind(event.query.queryKey)) timer = setTimeout(flush, delayMs)
  })
  const onLeave = () => { if (timer !== undefined) flush() }
  if (typeof window !== 'undefined') window.addEventListener('pagehide', onLeave)
  return () => {
    stopListening()
    if (timer !== undefined) clearTimeout(timer)
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', onLeave)
  }
}
