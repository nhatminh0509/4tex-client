import { describe, expect, it, vi } from 'vitest'
import { testRpc } from './rpc-test'

const rpc = (answers: Record<string, unknown>) => vi.fn(async (_url: unknown, init: { body: string }) => {
  const { method } = JSON.parse(init.body) as { method: string }
  const a = answers[method]
  if (a instanceof Response) return a
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: a }))
}) as unknown as typeof fetch

describe('testRpc', () => {
  it('reports the block and the speed of an endpoint that serves the expected network', async () => {
    const r = await testRpc('https://rpc.example.com', 8453, rpc({ eth_chainId: '0x2105', eth_blockNumber: '0x10' }))
    expect(r).toMatchObject({ ok: true, chainId: 8453, block: 16n })
    expect(r.ms).toBeGreaterThanOrEqual(0)
    expect(r.wrongChain).toBe(false)
  })

  it('says when the endpoint is for another network', async () => {
    const r = await testRpc('https://rpc.example.com', 8453, rpc({ eth_chainId: '0x1', eth_blockNumber: '0x10' }))
    expect(r).toMatchObject({ ok: false, chainId: 1, wrongChain: true })
  })

  it('reports an HTTP failure, an RPC error, and a request the browser blocked', async () => {
    expect((await testRpc('https://x', 1, rpc({ eth_chainId: new Response('no', { status: 403 }), eth_blockNumber: '0x1' }))).error).toBe('HTTP 403')
    const rpcError = vi.fn(async () => new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32601, message: 'method not found' } }))) as unknown as typeof fetch
    expect((await testRpc('https://x', 1, rpcError)).error).toBe('method not found')
    const blocked = vi.fn(async () => { throw new TypeError('Failed to fetch') }) as unknown as typeof fetch
    const r = await testRpc('https://x', 1, blocked)
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/Could not reach it/)
  })
})
