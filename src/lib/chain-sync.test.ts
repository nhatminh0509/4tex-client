import { describe, expect, it, vi } from 'vitest'
import { judgeSync, parseChainDocs, readChain, type ChainDoc } from './chain-sync'

const SAVED = Date.parse('2026-12-25T06:14:48.000Z')

describe('parseChainDocs', () => {
  it('reads the chain, its block, when it was saved, and every RPC once', () => {
    const [chain] = parseChainDocs(`{
      "chainId" : "130", "name" : "Unichain", "isProcessLog" : true, "isDeleted" : false,
      "rpcs" : [ "https://a.example.com/key", "https://b.example.com" ],
      "currentBlock" : NumberInt(67430927),
      "lastUpdateBlockAt" : ISODate("2026-12-25T06:14:48.000+0000"),
      "additionalRpcs" : [ "https://c.example.com", "https://b.example.com" ]
    }`)
    expect(chain).toEqual({
      name: 'Unichain',
      doc: {
        chainId: 130, currentBlock: 67430927n, savedAt: SAVED, flags: [],
        rpcs: ['https://a.example.com/key', 'https://b.example.com', 'https://c.example.com'],
      },
    })
  })

  it('takes a number or its digits for the chain and the block, and no save time', () => {
    const [a, b] = parseChainDocs(`{ chainId: 1, currentBlock: "5", rpcs: ["https://a.example.com"] } { chainId: "1", currentBlock: NumberLong("5"), rpcs: ["https://a.example.com"] }`)
    expect(a.doc).toMatchObject({ chainId: 1, currentBlock: 5n, savedAt: undefined })
    expect(b.doc).toMatchObject({ chainId: 1, currentBlock: 5n })
  })

  it('says what a document lacks, and still reads the others', () => {
    const chains = parseChainDocs(`
      { "name": "No id", "currentBlock": 1, "rpcs": ["https://a.example.com"] }
      { "chainId": "1", "currentBlock": -4, "rpcs": ["https://a.example.com"] }
      { "chainId": "1", "currentBlock": 4, "rpcs": [] }
      { "chainId": "1", "currentBlock": 4, "rpcs": ["https://a.example.com"] }`)
    expect(chains.map((c) => c.problem)).toEqual([
      'This document has no valid chainId.', 'This document has no valid currentBlock.',
      'This document has no URL in rpcs or additionalRpcs.', undefined,
    ])
    expect(chains[0].name).toBe('No id')
    expect(chains[3].doc?.currentBlock).toBe(4n)
  })

  it('points out the fields that may explain a chain that does not move', () => {
    expect(parseChainDocs('{ chainId: 1, currentBlock: 1, rpcs: ["https://a.example.com"], isDeleted: true, isProcessLog: false }')[0].doc?.flags)
      .toEqual(['isDeleted: true', 'isProcessLog: false'])
  })
})

type Node = { chainId: number; head: number; blockTime?: number; noBlocks?: boolean }
/** RPCs by host. Block `n` of a node is made at `n * blockTime` seconds. */
const network = (nodes: Record<string, Node | 'down'>) => vi.fn(async (url: unknown, init: { body: string }) => {
  const node = nodes[new URL(String(url)).host]
  if (!node || node === 'down') throw new TypeError('Failed to fetch')
  const { method, params } = JSON.parse(init.body) as { method: string; params: string[] }
  const hex = (n: number) => `0x${n.toString(16)}`
  const block = Number(params[0])
  const result = method === 'eth_chainId' ? hex(node.chainId)
    : method === 'eth_blockNumber' ? hex(node.head)
    : node.noBlocks || block > node.head ? null : { timestamp: hex(block * (node.blockTime ?? 2)) }
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }))
}) as unknown as typeof fetch

const doc = (over: Partial<ChainDoc> = {}): ChainDoc => ({
  chainId: 8453, currentBlock: 100n, flags: [], rpcs: ['https://a.example.com', 'https://b.example.com'], ...over,
})

describe('readChain', () => {
  it('takes the newest block among the RPCs, with the times of both blocks', async () => {
    const r = await readChain(doc(), network({ 'a.example.com': { chainId: 8453, head: 110 }, 'b.example.com': { chainId: 8453, head: 112 } }))
    expect(r).toMatchObject({ head: 112n, headTime: 224_000, currentBlockTime: 200_000 })
    expect(r.rpcs.map((x) => x.test.ok)).toEqual([true, true])
  })

  it('leaves out an RPC of another chain, however new its block', async () => {
    const r = await readChain(doc(), network({ 'a.example.com': { chainId: 8453, head: 110 }, 'b.example.com': { chainId: 130, head: 999_999 } }))
    expect(r.head).toBe(110n)
    expect(r.rpcs[1].test).toMatchObject({ ok: false, wrongChain: true, chainId: 130 })
  })

  it('goes on without an RPC that fails, and without one that has no blocks to read', async () => {
    const r = await readChain(doc({ rpcs: ['https://down.example.com', 'http://plain.example.com', 'https://a.example.com', 'https://b.example.com'] }), network({
      'down.example.com': 'down', 'a.example.com': { chainId: 8453, head: 110 }, 'b.example.com': { chainId: 8453, head: 112, noBlocks: true },
    }))
    expect(r).toMatchObject({ head: 110n, headTime: 220_000 })
    expect(r.rpcs.map((x) => x.test.ok)).toEqual([false, false, true, true])
    expect(r.rpcs[1].test.error).toMatch(/https/)
  })

  it('reports no newest block when every RPC fails, instead of throwing', async () => {
    const r = await readChain(doc(), network({ 'a.example.com': 'down', 'b.example.com': 'down' }))
    expect(r.head).toBeUndefined()
    expect(judgeSync(doc(), r).status).toBe('unknown')
  })

  it('does not ask for the time of a block the chain has not made', async () => {
    const fetchFn = network({ 'a.example.com': { chainId: 8453, head: 90 }, 'b.example.com': { chainId: 8453, head: 91 } })
    const r = await readChain(doc(), fetchFn)
    expect(r).toMatchObject({ head: 91n })
    expect(fetchFn).toHaveBeenCalledTimes(4)
    expect(judgeSync(doc(), r)).toEqual({ status: 'ahead', blocks: -9n })
  })
})

describe('judgeSync', () => {
  // The document was saved 1 second after its block was made, and is checked `age` seconds later.
  const at = (age: number, over: { currentBlockTime?: number; headTime?: number } = {}) => {
    const checkedAt = SAVED + age * 1000
    return { head: 2000n, headTime: checkedAt, currentBlockTime: SAVED - 1000, checkedAt, ...over }
  }
  const saved = { currentBlock: 1000n, savedAt: SAVED }

  it('is synced within the allowed delay, however many blocks that is', () => {
    expect(judgeSync(saved, at(60))).toEqual({ status: 'synced', blocks: 1000n, delay: 61_000, delayWhenSaved: 1000 })
    expect(judgeSync(saved, at(119)).status).toBe('synced')
    expect(judgeSync(saved, at(120)).status).not.toBe('synced')
    expect(judgeSync(saved, at(120), { allowedDelay: 300_000 }).status).toBe('synced')
  })

  it('does not blame the chain when only the document is old', () => {
    expect(judgeSync(saved, at(3600))).toMatchObject({ status: 'outdated', delayWhenSaved: 1000 })
  })

  it('says a chain stopped when documents pasted with it were saved well after it', () => {
    expect(judgeSync(saved, at(3600), { newestSave: SAVED + 3_500_000 }).status).toBe('stopped')
    expect(judgeSync(saved, at(3600), { newestSave: SAVED + 30_000 }).status).toBe('outdated')
  })

  it('is behind when the block was already old as the document was saved, or when that is not known', () => {
    const reading = at(10, { currentBlockTime: SAVED - 600_000 })
    expect(judgeSync(saved, reading)).toMatchObject({ status: 'behind', delay: 610_000, delayWhenSaved: 600_000 })
    expect(judgeSync({ currentBlock: 1000n }, reading)).toMatchObject({ status: 'behind', delayWhenSaved: undefined })
  })

  it('does not call a chain synced with RPCs whose newest block is old', () => {
    expect(judgeSync(saved, at(3600, { headTime: SAVED })).status).toBe('stuck')
  })

  it('does not guess without the block times', () => {
    expect(judgeSync(saved, { head: 2000n, checkedAt: SAVED })).toEqual({ status: 'unknown', blocks: 1000n })
  })
})
