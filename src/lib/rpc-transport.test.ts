import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPublicClient, parseAbi, type Hex } from 'viem'
import { base } from 'viem/chains'
import { clearRpcHealth, dynamicFallback, markUnreachable, orderByHealth } from './rpc-transport'

const A = 'https://a.example.com'
const B = 'https://b.example.com'
const C = 'https://c.example.com'

type Reply = { status?: number; result?: unknown; error?: { code: number; message: string; data?: unknown } }

/** A fake network: each URL answers as scripted; every call is recorded. */
function network(script: Record<string, (method: string) => Reply>) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body) as { id: number; method: string } | { id: number; method: string }[]
    const one = Array.isArray(body) ? body[0] : body
    calls.push(`${new URL(url).host} ${one.method}`)
    // viem adds a trailing slash to a bare origin.
    const reply = (script[url.replace(/\/$/, '')] ?? (() => ({ status: 500 })))(one.method)
    if (reply.status && reply.status !== 200) return new Response('upstream error', { status: reply.status })
    const payload = { jsonrpc: '2.0', id: one.id, ...(reply.error ? { error: reply.error } : { result: reply.result }) }
    return new Response(JSON.stringify(Array.isArray(body) ? [payload] : payload))
  }))
  return calls
}

const client = (urls: () => string[]) => createPublicClient({ chain: base, transport: dynamicFallback(urls) })

beforeEach(() => { clearRpcHealth() })
afterEach(() => vi.unstubAllGlobals())

describe('dynamicFallback', () => {
  it('uses the first URL, and moves to the next when it cannot answer', async () => {
    const calls = network({ [A]: () => ({ status: 503 }), [B]: () => ({ result: '0x10' }) })
    expect(await client(() => [A, B]).getBlockNumber()).toBe(16n)
    expect(calls.filter((c) => c.endsWith('eth_blockNumber')).map((c) => c.split(' ')[0])).toContain('b.example.com')
    expect(calls[0]).toContain('a.example.com')
  })

  it('goes through the whole list, and fails only when every URL has failed', async () => {
    const calls = network({ [A]: () => ({ status: 500 }), [B]: () => ({ status: 502 }), [C]: () => ({ result: '0x2a' }) })
    expect(await client(() => [A, B, C]).getBlockNumber()).toBe(42n)
    expect(new Set(calls.map((c) => c.split(' ')[0]))).toEqual(new Set(['a.example.com', 'b.example.com', 'c.example.com']))
    network({ [A]: () => ({ status: 500 }), [B]: () => ({ status: 500 }) })
    await expect(client(() => [A, B]).getBlockNumber()).rejects.toThrow()
  })

  it('returns a revert to the caller instead of asking the next URL, since every URL would say the same', async () => {
    const abi = parseAbi(['function f() view returns (uint256)'])
    const calls = network({
      [A]: (m) => (m === 'eth_call' ? { error: { code: 3, message: 'execution reverted: nope', data: '0x08c379a0' } } : { result: '0x1' }),
      [B]: () => ({ result: '0x0000000000000000000000000000000000000000000000000000000000000001' }),
    })
    await expect(client(() => [A, B]).readContract({ address: '0x0000000000000000000000000000000000000001', abi, functionName: 'f' })).rejects.toThrow(/revert/i)
    expect(calls.some((c) => c.startsWith('b.example.com eth_call'))).toBe(false)
  })

  it('reads the list on every request, so a change applies at once', async () => {
    const calls = network({ [A]: () => ({ result: '0x1' }), [B]: () => ({ result: '0x2' }) })
    let urls = [A]
    const c = client(() => urls)
    expect(await c.getBlockNumber({ cacheTime: 0 })).toBe(1n)
    urls = [B]
    expect(await c.getBlockNumber({ cacheTime: 0 })).toBe(2n)
    expect(calls.map((x) => x.split(' ')[0])).toEqual(['a.example.com', 'b.example.com'])
  })

  it('tries an RPC that just failed last for a while, so later requests do not wait for it again', async () => {
    const calls = network({ [A]: () => ({ status: 503 }), [B]: () => ({ result: '0x7' }) })
    const c = client(() => [A, B])
    await c.getBlockNumber({ cacheTime: 0 })
    calls.length = 0
    await c.getBlockNumber({ cacheTime: 0 })
    expect(calls.map((x) => x.split(' ')[0])).toEqual(['b.example.com'])
  })
})

describe('orderByHealth', () => {
  it('moves recently failed URLs to the end, keeps the rest in order, and forgives them after 30 seconds', () => {
    markUnreachable(A, 1_000)
    expect(orderByHealth([A, B, C], 2_000)).toEqual([B, C, A])
    expect(orderByHealth([A, B, C], 1_000 + 30_000)).toEqual([A, B, C])
    expect(orderByHealth([B, C], 2_000)).toEqual([B, C])
  })
})

describe('what a bad server answers', () => {
  it('is not mistaken for a failure of the RPC when the answer is a clean error', async () => {
    network({ [A]: (m) => (m === 'eth_getBalance' ? { error: { code: -32602, message: 'invalid argument' } } : { result: '0x1' }) })
    await expect(client(() => [A]).request({ method: 'eth_getBalance', params: ['0x0' as Hex, 'latest'] })).rejects.toThrow()
    expect(orderByHealth([A, B])).toEqual([A, B])
  })
})
