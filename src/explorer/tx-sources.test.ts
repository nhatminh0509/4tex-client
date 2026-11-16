import { afterEach, describe, expect, it, vi } from 'vitest'
import { EXPLORER_SOURCES, fromExplorers, parityToFrame } from './tx-sources'

const HASH = '0x3813bf5bd01e3747ce16778ef7e85f880d1454b9aa7fb8b9c59dd06ef7165161'
const BASE = 8453
const blockscout = EXPLORER_SOURCES.find((s) => s.name === 'Blockscout')!

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Answers Blockscout paths from a table; an unlisted path is a 404 (not indexed). */
function stubBlockscout(routes: Record<string, () => Response>) {
  const fetchMock = vi.fn(async (url: string | URL | Request) => {
    const path = new URL(String(url)).pathname.replace('/api/v2', '')
    const route = routes[path]
    return route ? route() : json({ message: 'Not found' }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const bsTx = {
  hash: HASH, block_number: 58054007, position: 5, status: 'ok', nonce: 49,
  from: { hash: '0xC750ee4325087596CA418eBB83E467016eB546fc' }, to: { hash: '0x6fF5693b99212Da76ad316178A184AB56D299b43' },
  created_contract: null, raw_input: '0x3593564c', value: '199635119648366', gas_limit: '40397', gas_used: '34147',
  gas_price: '6022721', max_fee_per_gas: '11022721', max_priority_fee_per_gas: '1022721', type: 2,
}
const bsLogs = {
  items: [{
    address: { hash: '0x498581fF718922c3f8e6A244956aF099B2652b2b' }, topics: ['0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f', null, null, null],
    data: '0x1234', index: 14, block_number: 58054007, transaction_hash: HASH,
  }],
  next_page_params: null,
}
const bsBlock = { height: 58054007, hash: '0xfa4982d4cdabc4bf93dc62215720ce5d36cb7ae980dbb493ac15771b74c70f93', timestamp: '2026-11-16T03:52:57.000000Z', base_fee_per_gas: '6022721' }

afterEach(() => { vi.unstubAllGlobals() })

describe('Blockscout mined transaction', () => {
  it('maps a mined transaction, its receipt, logs and block to the viem shapes', async () => {
    stubBlockscout({
      [`/transactions/${HASH}`]: () => json(bsTx),
      [`/transactions/${HASH}/logs`]: () => json(bsLogs),
      '/blocks/58054007': () => json(bsBlock),
    })
    const found = await blockscout.mined(BASE, HASH)
    expect(found).toBeDefined()
    const { tx, receipt, block } = found!
    expect(tx.hash).toBe(HASH)
    expect(tx.blockNumber).toBe(58054007n)
    expect(tx.blockHash).toBe(bsBlock.hash)
    expect(tx.value).toBe(199635119648366n)
    expect(tx.type).toBe('eip1559')
    expect(receipt.status).toBe('success')
    expect(receipt.gasUsed).toBe(34147n)
    expect(receipt.effectiveGasPrice).toBe(6022721n)
    expect(receipt.contractAddress).toBeNull()
    // A null topic is an absent one, not a topic.
    expect(receipt.logs[0].topics).toEqual(['0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f'])
    expect(receipt.logs[0].logIndex).toBe(14)
    expect(block.timestamp).toBe(BigInt(Date.parse('2026-11-16T03:52:57Z') / 1000))
    expect(block.baseFeePerGas).toBe(6022721n)
  })

  it('reads every page of logs', async () => {
    const page2 = { items: [{ ...bsLogs.items[0], index: 15 }], next_page_params: null }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const u = new URL(url)
      if (u.pathname.endsWith('/logs') && u.searchParams.get('index') === '14') return json(page2)
      if (u.pathname.endsWith('/logs')) return json({ items: bsLogs.items, next_page_params: { index: 14 } })
      if (u.pathname.endsWith(HASH)) return json(bsTx)
      return json(bsBlock)
    }))
    const found = await blockscout.mined(BASE, HASH)
    expect(found!.receipt.logs.map((l) => l.logIndex)).toEqual([14, 15])
  })

  it('gives nothing for a transaction it has not indexed, or one still pending', async () => {
    stubBlockscout({})
    expect(await blockscout.mined(BASE, HASH)).toBeUndefined()
    stubBlockscout({ [`/transactions/${HASH}`]: () => json({ ...bsTx, block_number: null, status: null, gas_price: null, gas_used: null }) })
    expect(await blockscout.mined(BASE, HASH)).toBeUndefined()
  })

  it('throws when the request fails, so the next source is tried', async () => {
    stubBlockscout({ [`/transactions/${HASH}`]: () => json({}, 503) })
    await expect(blockscout.mined(BASE, HASH)).rejects.toThrow('HTTP 503')
  })
})

describe('Blockscout trace, latest block and token', () => {
  it('returns the raw call tree and the newest block height', async () => {
    const root = { type: 'CALL', from: '0xc750ee4325087596ca418ebb83e467016eb546fc', to: '0x6ff5693b99212da76ad316178a184ab56d299b43', input: '0x3593564c', gas: '0x9dcd', gasUsed: '0x8563', calls: [] }
    stubBlockscout({
      [`/transactions/${HASH}/raw-trace`]: () => json(root),
      '/blocks': () => json({ items: [{ height: 58054986 }] }),
      '/tokens/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913': () => json({ symbol: 'USDC', decimals: '6' }),
    })
    expect(await blockscout.trace(BASE, HASH)).toEqual(root)
    expect(await blockscout.latestBlock(BASE)).toBe(58054986n)
    expect(await blockscout.tokenMeta(BASE, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')).toEqual({ symbol: 'USDC', decimals: 6 })
  })

  it('has no trace for a transaction without one', async () => {
    stubBlockscout({ [`/transactions/${HASH}/raw-trace`]: () => json({}) })
    expect(await blockscout.trace(BASE, HASH)).toBeUndefined()
  })
})

describe('Etherscan-compatible source', () => {
  it('gives nothing when the transaction is unknown (a null result)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ jsonrpc: '2.0', id: 1, result: null })))
    const routescan = EXPLORER_SOURCES.find((s) => s.name === 'Routescan')!
    expect(await routescan.mined(1, HASH)).toBeUndefined()
  })

  it('throws on an API error such as an unsupported chain', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ status: '0', message: 'NOTOK', result: 'chain not supported' })))
    const routescan = EXPLORER_SOURCES.find((s) => s.name === 'Routescan')!
    await expect(routescan.latestBlock(1)).rejects.toThrow('chain not supported')
  })

  it('is not used on chains it does not serve', () => {
    const routescan = EXPLORER_SOURCES.find((s) => s.name === 'Routescan')!
    expect(routescan.supports(1)).toBe(true)
    expect(routescan.supports(BASE)).toBe(false)
  })
})

describe('fromExplorers', () => {
  it('skips a source that fails and reports the one that answers', async () => {
    const answer = await fromExplorers(1, async (s) => {
      if (s.name === 'Blockscout') throw new Error('down')
      return s.name === 'Routescan' ? 42 : undefined
    })
    expect(answer).toEqual({ value: 42, source: 'Routescan' })
  })

  it('gives undefined when no source answers', async () => {
    expect(await fromExplorers(BASE, async () => undefined)).toBeUndefined()
  })
})

describe('Parity trace list', () => {
  const entry = (traceAddress: number[], callType: string, from: string, to: string, extra: object = {}) => ({
    type: 'call', traceAddress, subtraces: 0, action: { callType, from, to, input: '0x1234', value: '0x0', gas: '0x10' }, result: { gasUsed: '0x5', output: '0x' }, ...extra,
  })
  const A = '0x0a7bc629be5fa46ff2a18a1acdf10f3b1aaa754d'
  const R = '0x7a250d5630b4cf539739df2c5dacb4c659f2488d'
  const P = '0x12d18ddf9b607c065a93099330811ae7ede9468b'
  const W = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2'

  it('builds the call tree from traceAddress, with siblings in call order', () => {
    // Given out of order on purpose: the builder must not rely on the order of the list.
    const root = parityToFrame([
      entry([2, 0], 'call', R, W),
      entry([], 'call', A, R),
      entry([1], 'call', R, P, { result: null, error: 'Reverted' }),
      entry([0], 'staticcall', R, P),
      entry([2], 'call', R, P),
    ] as never)!
    expect(root.type).toBe('CALL')
    expect(root.to).toBe(R)
    expect(root.calls!.map((c) => c.type)).toEqual(['STATICCALL', 'CALL', 'CALL'])
    expect(root.calls![1].error).toBe('Reverted')
    expect(root.calls![2].calls![0].to).toBe(W)
    expect(root.calls![2].input).toBe('0x1234')
    expect(root.calls![2].gasUsed).toBe('0x5')
  })

  it('maps a create and a selfdestruct to their own shapes', () => {
    const root = parityToFrame([
      entry([], 'call', A, R),
      { type: 'create', traceAddress: [0], action: { from: R, init: '0x6000', value: '0x0', gas: '0x1' }, result: { address: '0x1111111111111111111111111111111111111111', code: '0x60' } },
      { type: 'suicide', traceAddress: [1], action: { address: R, refundAddress: A, balance: '0x7' }, result: null },
    ] as never)!
    expect(root.calls![0]).toMatchObject({ type: 'CREATE', to: '0x1111111111111111111111111111111111111111', input: '0x6000', output: '0x60' })
    expect(root.calls![1]).toMatchObject({ type: 'SELFDESTRUCT', to: A, value: '0x7' })
  })

  it('answers undefined for a list whose parent is missing', () => {
    expect(parityToFrame([entry([0, 0], 'call', R, W)] as never)).toBeUndefined()
  })

  it('reads a Blockscout raw trace given as a list', async () => {
    const h = '0x0dd08d9156c800f03c08b0d86446909fe5e4aec5dbe05ff1017c2dec12b5b911'
    vi.stubGlobal('fetch', vi.fn(async () => json([entry([], 'call', A, R)])))
    const blockscoutEth = EXPLORER_SOURCES.find((s) => s.name === 'Blockscout')!
    const root = await blockscoutEth.trace(1, h)
    expect(root).toMatchObject({ type: 'CALL', to: R })
  })
})
