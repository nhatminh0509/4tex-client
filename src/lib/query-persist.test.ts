import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { TX_CACHE_MS } from '../explorer/load-tx'
import type { KV } from './idb-kv'
import { isPersistable, restoreQueryCache, saveQueryCache, startQueryCachePersist } from './query-persist'

const HASH = `0x${'ab'.repeat(32)}`
const BUILD = 'build-1'
const T0 = 1_800_000_000_000

/** Stores values by structured clone, like IndexedDB, so anything it cannot clone would fail here too. */
function memoryKv() {
  const data = new Map<string, unknown>()
  const kv: KV & { data: Map<string, unknown>; sets: number } = {
    data, sets: 0,
    get: async (k) => (data.has(k) ? structuredClone(data.get(k)) : undefined),
    set: async (k, v) => { kv.sets++; data.set(k, structuredClone(v)) },
  }
  return kv
}

const mined = {
  loaded: { kind: 'mined', tx: { hash: HASH, value: 5n, gas: 21_000n }, receipt: { blockNumber: 123n, status: 'success' }, block: { timestamp: 1_700_000_000n } },
  decoded: { logs: [], contracts: { '0x0000000000000000000000000000000000000001': { abi: [{ type: 'function', name: 'f', inputs: [], outputs: [], stateMutability: 'view' }], source: 'sourcify' } } },
  transfers: [{ logIndex: 0, value: 10n ** 18n }],
}

function client(at = T0) {
  vi.setSystemTime(at)
  return new QueryClient()
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('isPersistable', () => {
  const q = (queryKey: unknown[], data: unknown, over: Record<string, unknown> = {}) =>
    ({ queryKey, state: { status: 'success', data, dataUpdatedAt: T0, ...over } }) as never

  it('keeps a mined transaction and the other page lookups, and nothing that must be asked again', () => {
    expect(isPersistable(q(['tx', 8453, HASH, 'fp'], mined), T0)).toBe(true)
    expect(isPersistable(q(['tx', 8453, HASH, 'fp'], { loaded: { kind: 'pending' } }), T0)).toBe(false)
    expect(isPersistable(q(['tx', 8453, HASH, 'fp'], { loaded: { kind: 'not-found' } }), T0)).toBe(false)
    expect(isPersistable(q(['trace', 8453, HASH, 'fp'], { status: 'ok' }), T0)).toBe(true)
    expect(isPersistable(q(['trace', 8453, HASH, 'fp'], { status: 'error' }), T0)).toBe(false)
    expect(isPersistable(q(['trace-raw', 8453, HASH], { status: 'ok' }), T0)).toBe(true)
    expect(isPersistable(q(['trace-raw', 8453, HASH], { status: 'error', message: 'x' }), T0)).toBe(false)
    expect(isPersistable(q(['latest-block', 8453], 123n), T0)).toBe(true)
    expect(isPersistable(q(['nested-signature', '0xa9059cbb'], new Map()), T0)).toBe(true)
  })

  it('keeps a simulated transaction and its trace like a mined one', () => {
    expect(isPersistable(q(['sim-tx', 8453, '{"block":"100"}', 'fp'], mined), T0)).toBe(true)
    expect(isPersistable(q(['sim-tx', 8453, '{"block":"100"}', 'fp'], mined, { status: 'error' }), T0)).toBe(false)
    expect(isPersistable(q(['sim-trace-raw', 8453, '{"block":"100"}', 'own'], { status: 'ok' }), T0)).toBe(true)
    expect(isPersistable(q(['sim-trace-raw', 8453, '{"block":"100"}', 'own'], { status: 'error', message: 'x' }), T0)).toBe(false)
    expect(isPersistable(q(['sim-trace', 8453, '{"block":"100"}', 'fp'], { status: 'ok' }), T0)).toBe(true)
  })

  it('ignores live data, failed queries and anything past the cache time', () => {
    expect(isPersistable(q(['quote', 8453, 'x'], { amount: 1n }), T0)).toBe(false)
    expect(isPersistable(q(['tx', 8453, HASH, 'fp'], mined, { status: 'error' }), T0)).toBe(false)
    expect(isPersistable(q(['tx', 8453, HASH, 'fp'], mined), T0 + TX_CACHE_MS)).toBe(true)
    expect(isPersistable(q(['tx', 8453, HASH, 'fp'], mined), T0 + TX_CACHE_MS + 1)).toBe(false)
  })
})

describe('save and restore', () => {
  it('brings back a loaded transaction after a reload with its BigInt values, its Map and the time it was loaded', async () => {
    const kv = memoryKv()
    const before = client()
    before.setQueryData(['tx', 8453, HASH, 'fp'], mined)
    before.setQueryData(['nested-signature', '0xa9059cbb'], new Map([['0xa9059cbb', ['transfer(address,uint256)']]]))
    await saveQueryCache(before, kv, BUILD, T0)

    const after = client(T0 + 60_000)
    expect(await restoreQueryCache(after, kv, BUILD, T0 + 60_000)).toBe(2)
    const tx = after.getQueryData(['tx', 8453, HASH, 'fp']) as typeof mined
    expect(tx.loaded.receipt.blockNumber).toBe(123n)
    expect(tx.transfers[0].value).toBe(10n ** 18n)
    expect(after.getQueryState(['tx', 8453, HASH, 'fp'])?.dataUpdatedAt).toBe(T0)
    expect(after.getQueryData(['nested-signature', '0xa9059cbb'])).toEqual(new Map([['0xa9059cbb', ['transfer(address,uint256)']]]))
  })

  it('leaves out live data and transactions that are not mined', async () => {
    const kv = memoryKv()
    const before = client()
    before.setQueryData(['quote', 8453, 'x'], { amount: 1n })
    before.setQueryData(['tx', 8453, HASH, 'fp'], { loaded: { kind: 'pending' } })
    await saveQueryCache(before, kv, BUILD, T0)
    const after = client()
    expect(await restoreQueryCache(after, kv, BUILD, T0)).toBe(0)
    expect(after.getQueryData(['quote', 8453, 'x'])).toBeUndefined()
  })

  it('drops what is older than the cache time, and a record from another build', async () => {
    const kv = memoryKv()
    const before = client()
    before.setQueryData(['tx', 8453, HASH, 'fp'], mined)
    await saveQueryCache(before, kv, BUILD, T0)
    expect(await restoreQueryCache(client(), kv, BUILD, T0 + TX_CACHE_MS + 1)).toBe(0)
    expect(await restoreQueryCache(client(), kv, 'another-build', T0)).toBe(0)
    expect(await restoreQueryCache(client(), kv, BUILD, T0 + TX_CACHE_MS)).toBe(1)
  })

  it('survives a missing, damaged or unreadable record', async () => {
    const empty = memoryKv()
    expect(await restoreQueryCache(client(), empty, BUILD)).toBe(0)
    const damaged = memoryKv()
    damaged.data.set('react-query', { buster: BUILD, state: 'nope' })
    expect(await restoreQueryCache(client(), damaged, BUILD)).toBe(0)
    const broken: KV = { get: async () => { throw new Error('IndexedDB is not available') }, set: async () => {} }
    expect(await restoreQueryCache(client(), broken, BUILD)).toBe(0)
  })
})

describe('startQueryCachePersist', () => {
  it('writes shortly after a persisted query changes, in one write for a burst, and ignores live data', async () => {
    const kv = memoryKv()
    const c = client()
    const stop = startQueryCachePersist(c, kv, BUILD, 500)
    c.setQueryData(['quote', 8453, 'x'], { amount: 1n })
    await vi.advanceTimersByTimeAsync(1000)
    expect(kv.sets).toBe(0)

    c.setQueryData(['tx', 8453, HASH, 'fp'], mined)
    c.setQueryData(['latest-block', 8453], 123n)
    await vi.advanceTimersByTimeAsync(400)
    expect(kv.sets).toBe(0)
    await vi.advanceTimersByTimeAsync(200)
    expect(kv.sets).toBe(1)
    expect(await restoreQueryCache(client(T0), kv, BUILD, T0)).toBe(2)

    stop()
    c.setQueryData(['latest-block', 8453], 124n)
    await vi.advanceTimersByTimeAsync(1000)
    expect(kv.sets).toBe(1)
  })

  it('does not throw when storing fails', async () => {
    const failing: KV = { get: async () => undefined, set: async () => { throw new Error('QuotaExceededError') } }
    const c = client()
    startQueryCachePersist(c, failing, BUILD, 100)
    c.setQueryData(['latest-block', 8453], 1n)
    await vi.advanceTimersByTimeAsync(300)
  })
})
