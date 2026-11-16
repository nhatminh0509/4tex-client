import { beforeEach, describe, expect, it, vi } from 'vitest'
import { parseAbi, type Abi, type Address } from 'viem'
import { getV4Chain } from '../v4/chains'
import type { AbiSource, ScanFetcher } from './abi-sources'
import { etherscanFetcher } from './abi-sources'
import type { ProxyClient } from './proxy'
import { clearAbiCache, mergeAbis, resolveAbi } from './resolve-abi'

const A: Address = '0x1111111111111111111111111111111111111111'
const IMPL: Address = '0x2222222222222222222222222222222222222222'
const abiA = parseAbi(['function a()'])
const abiImpl = parseAbi(['function b()', 'function a()'])

const noProxy: ProxyClient = { getStorageAt: async () => undefined, readContract: async () => A }

function source(name: AbiSource, table: Record<string, { abi: Abi; implementations?: Address[] }>) {
  const fetch = vi.fn<ScanFetcher>(async (_c, address) => {
    const hit = table[address]
    return hit ? { abi: hit.abi, implementations: hit.implementations ?? [] } : undefined
  })
  return { name, fetch }
}

beforeEach(() => clearAbiCache())

describe('resolveAbi', () => {
  it('uses the pasted ABI as is, without asking explorers', async () => {
    const s = source('sourcify', { [A]: { abi: abiImpl } })
    const r = await resolveAbi({ client: noProxy, sources: [s], userAbi: () => abiA }, 8453, A)
    expect(r).toEqual({ abi: abiA, source: 'user' })
    expect(s.fetch).not.toHaveBeenCalled()
  })

  it('uses the shipped ABI for a known Uniswap contract', async () => {
    const s = source('sourcify', {})
    const r = await resolveAbi({ client: noProxy, sources: [s], userAbi: () => undefined }, 8453, getV4Chain(8453).permit2)
    expect(r.source).toBe('built-in')
    expect(s.fetch).not.toHaveBeenCalled()
  })

  it('tries explorers in order, skipping misses and failures, and caches the answer', async () => {
    const failing = { name: 'sourcify' as const, fetch: vi.fn<ScanFetcher>(async () => { throw new Error('down') }) }
    const empty = source('blockscout', {})
    const hit = source('etherscan', { [A]: { abi: abiA } })
    const deps = { client: noProxy, sources: [failing, empty, hit], userAbi: () => undefined }
    expect(await resolveAbi(deps, 1, A)).toEqual({ abi: abiA, source: 'etherscan' })
    await resolveAbi(deps, 1, A)
    expect(hit.fetch).toHaveBeenCalledTimes(1)
  })

  it('merges a proxy ABI with its implementation reported by the explorer', async () => {
    const s = source('sourcify', { [A]: { abi: abiA, implementations: [IMPL] }, [IMPL]: { abi: abiImpl } })
    const r = await resolveAbi({ client: noProxy, sources: [s], userAbi: () => undefined }, 1, A)
    expect(r.implementation).toBe(IMPL)
    expect(r.implementationSource).toBe('sourcify')
    expect(r.abi?.map((i) => ('name' in i ? i.name : ''))).toEqual(['b', 'a'])
  })

  it('finds the implementation of an unverified proxy from its storage slot, at the tx block', async () => {
    const getStorageAt = vi.fn<ProxyClient['getStorageAt']>(async ({ slot }) =>
      slot.startsWith('0x3608') ? `0x000000000000000000000000${IMPL.slice(2)}` : undefined)
    const s = source('sourcify', { [IMPL]: { abi: abiImpl } })
    const r = await resolveAbi({ client: { getStorageAt, readContract: async () => A }, sources: [s], userAbi: () => undefined }, 1, A, { blockNumber: 7n })
    expect(r).toMatchObject({ source: 'sourcify', implementation: IMPL, implementationSource: 'sourcify' })
    expect(getStorageAt.mock.calls[0][0].blockNumber).toBe(7n)
  })

  it('does not remember a miss caused by a transient failure', async () => {
    let calls = 0
    const flaky = { name: 'sourcify' as const, fetch: vi.fn<ScanFetcher>(async () => { if (calls++ === 0) throw new Error('HTTP 429'); return { abi: abiA, implementations: [] } }) }
    const deps = { client: noProxy, sources: [flaky], userAbi: () => undefined }
    expect((await resolveAbi(deps, 1, A)).abi).toBeUndefined()
    await new Promise((r) => setTimeout(r, 0))
    expect((await resolveAbi(deps, 1, A)).abi).toEqual(abiA)
  })

  it('reads proxy slots only for contracts no explorer knows, falling back to the latest block', async () => {
    const getStorageAt = vi.fn<ProxyClient['getStorageAt']>(async ({ slot, blockNumber }) => {
      if (blockNumber !== undefined) throw new Error('missing trie node')
      return slot.startsWith('0x3608') ? `0x000000000000000000000000${IMPL.slice(2)}` : undefined
    })
    const verified = source('sourcify', { [A]: { abi: abiA } })
    await resolveAbi({ client: { getStorageAt, readContract: async () => A }, sources: [verified], userAbi: () => undefined }, 1, A, { blockNumber: 7n })
    expect(getStorageAt).not.toHaveBeenCalled()
    clearAbiCache()
    const r = await resolveAbi({ client: { getStorageAt, readContract: async () => A }, sources: [source('sourcify', { [IMPL]: { abi: abiImpl } })], userAbi: () => undefined }, 1, A, { blockNumber: 7n })
    expect(r.implementation).toBe(IMPL)
  })

  it('returns no ABI when nothing knows the contract', async () => {
    const r = await resolveAbi({ client: noProxy, sources: [source('sourcify', {})], userAbi: () => undefined }, 1, A)
    expect(r.abi).toBeUndefined()
  })
})

describe('mergeAbis', () => {
  it('keeps the first item per signature', () => {
    expect(mergeAbis(abiImpl, abiA, undefined)).toHaveLength(2)
  })
})

describe('etherscanFetcher', () => {
  it('is skipped without a key and reads ABI and Implementation with one', async () => {
    expect(await etherscanFetcher('')(1, A)).toBeUndefined()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      status: '1', result: [{ ABI: JSON.stringify(abiA), Implementation: IMPL }],
    }))))
    expect(await etherscanFetcher('k')(1, A)).toEqual({ abi: abiA, implementations: [IMPL] })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: '1', result: [{ ABI: 'Contract source code not verified' }] }))))
    expect(await etherscanFetcher('k')(1, A)).toBeUndefined()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: '0', message: 'NOTOK', result: 'Max rate limit reached' }))))
    await expect(etherscanFetcher('k')(1, A)).rejects.toThrow(/rate limit/)
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })))
    await expect(etherscanFetcher('k')(1, A)).rejects.toThrow(/HTTP 503/)
    vi.unstubAllGlobals()
  })
})
