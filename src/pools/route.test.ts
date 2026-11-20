import { describe, expect, it, vi } from 'vitest'
import { decodeAbiParameters, getAddress, zeroAddress, type Address, type Hex, type PublicClient } from 'viem'
import { base } from 'viem/chains'
import { getV4Chain } from '../v4/chains'
import { CONTRACT_BALANCE, OPEN_DELTA } from '../v4/router'
import { decodeRouterCommands } from '../router/decode-commands'
import type { PoolRef } from './pool-ref'
import { MAX_HOPS, RouteError, RouteQuoteError, buildRoutePlan, quoteRoute, resolveRoute, type RouteHop, type RouteIntent } from './route'

vi.mock('./swap', () => ({
  // A fake quoter: every hop doubles the input (exactIn) or needs half the output plus one (exactOut).
  quotePool: vi.fn(async (_c: unknown, _v: unknown, ref: PoolRef, a: { mode: string; amount: bigint }) => {
    if (ref.source === 'broken') throw new Error('no liquidity')
    return { amount: a.mode === 'exactIn' ? a.amount * 2n : a.amount / 2n + 1n }
  }),
}))

const v4 = getV4Chain(base.id)
const WETH = getAddress('0x4200000000000000000000000000000000000006')
const USDC = getAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
const DAI = getAddress('0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb')
const TKA = getAddress('0x00000000000000000000000000000000000000a1')
const ONE = getAddress('0x0000000000000000000000000000000000000001')
const TWO = getAddress('0x0000000000000000000000000000000000000002')
const POOL = getAddress('0x00000000000000000000000000000000000000b0')

const tok = (address: Address, symbol: string) => ({ address, symbol, decimals: 18 })
const pair = (a: Address, sa: string, b: Address, sb: string) =>
  BigInt(a) < BigInt(b) ? { token0: tok(a, sa), token1: tok(b, sb) } : { token0: tok(b, sb), token1: tok(a, sa) }
const v2 = (a: Address, sa: string, b: Address, sb: string, source = 'test'): PoolRef =>
  ({ version: 'v2', chainId: base.id, id: POOL, source, ...pair(a, sa, b, sb) })
const v3 = (a: Address, sa: string, b: Address, sb: string): PoolRef =>
  ({ version: 'v3', chainId: base.id, id: POOL, fee: 500, tickSpacing: 10, source: 'test', ...pair(a, sa, b, sb) })
const v4Pool = (a: Address, sa: string, b: Address, sb: string): PoolRef => {
  const p = pair(a, sa, b, sb)
  return {
    version: 'v4', chainId: base.id, id: `0x${'11'.repeat(32)}`, source: 'test', ...p,
    key: { currency0: p.token0.address, currency1: p.token1.address, fee: 3000, tickSpacing: 60, hooks: zeroAddress },
  }
}

const wethUsdc = v3(WETH, 'WETH', USDC, 'USDC')
const usdcDai = v2(USDC, 'USDC', DAI, 'DAI')
const ethTka = v4Pool(zeroAddress, 'ETH', TKA, 'TKA')
const tkaUsdc = v4Pool(TKA, 'TKA', USDC, 'USDC')

const names = (p: { commands: Hex; inputs: Hex[] }) => decodeRouterCommands(p.commands, p.inputs).map((c) =>
  c.actions ? `${c.name}(${c.actions.map((a) => a.name).join(',')})` : c.name)

const V23 = [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'bytes' }, { type: 'bool' }] as const
const V2P = [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'address[]' }, { type: 'bool' }] as const
const ADDR_UINT = [{ type: 'address' }, { type: 'uint256' }] as const
const SWEEP = [{ type: 'address' }, { type: 'address' }, { type: 'uint256' }] as const
const v4Params = (input: Hex) => decodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], input)[1]
const SETTLE = [{ type: 'address' }, { type: 'uint256' }, { type: 'bool' }] as const
const TAKE = [{ type: 'address' }, { type: 'address' }, { type: 'uint256' }] as const

const intent = (hops: RouteHop[], o: Partial<RouteIntent> = {}): RouteIntent => ({
  mode: 'exactIn', amounts: hops.map((_, i) => 1000n * 2n ** BigInt(i)).concat(1000n * 2n ** BigInt(hops.length)),
  limit: 1n, hookData: hops.map(() => '0x'), payNative: false, receiveNative: false, ...o,
})

describe('resolveRoute', () => {
  it('orders a mixed v3 → v2 route from the start token', () => {
    const hops = resolveRoute([wethUsdc, usdcDai], v4, WETH)
    expect(hops.map((h) => [h.tokenIn.symbol, h.tokenOut.symbol, h.zeroForOne, h.bridge])).toEqual([
      ['WETH', 'USDC', true, undefined], ['USDC', 'DAI', false, undefined],
    ])
  })

  it('accepts one pool and four pools, and refuses none or five', () => {
    expect(resolveRoute([wethUsdc], v4, USDC)[0].zeroForOne).toBe(false)
    const four = [wethUsdc, usdcDai, usdcDai, usdcDai]
    expect(resolveRoute(four, v4, WETH)).toHaveLength(4)
    expect(() => resolveRoute([], v4, WETH)).toThrow(RouteError)
    expect(() => resolveRoute([...four, usdcDai], v4, WETH)).toThrow(`at most ${MAX_HOPS}`)
  })

  it('names the hop that does not connect', () => {
    try {
      resolveRoute([wethUsdc, usdcDai, ethTka], v4, WETH)
      expect.unreachable()
    } catch (e) {
      expect(e).toBeInstanceOf(RouteError)
      expect((e as RouteError).hop).toBe(2)
      expect((e as RouteError).message).toBe('Pool 3 does not trade DAI.')
    }
  })

  it('refuses a start token outside the first pool and a pool from another network', () => {
    expect(() => resolveRoute([wethUsdc], v4, DAI)).toThrow('first pool')
    expect(() => resolveRoute([{ ...wethUsdc, chainId: 1 }], v4, WETH)).toThrow('another network')
  })

  it('bridges ETH to WETH and WETH to ETH between hops, but never at the start', () => {
    const wrap = resolveRoute([ethTka, wethUsdc], v4, TKA)
    expect(wrap.map((h) => h.bridge)).toEqual([undefined, 'wrap'])
    const unwrap = resolveRoute([wethUsdc, ethTka], v4, USDC)
    expect(unwrap.map((h) => h.bridge)).toEqual([undefined, 'unwrap'])
    expect(() => resolveRoute([ethTka], v4, WETH)).toThrow('first pool')
  })
})

describe('quoteRoute', () => {
  const client = {} as PublicClient
  const hops = resolveRoute([wethUsdc, usdcDai], v4, WETH)

  it('quotes exact input forward', async () => {
    expect(await quoteRoute(client, v4, hops, { mode: 'exactIn', amount: 100n, hookData: [], padBps: 50 })).toEqual([100n, 200n, 400n])
  })

  it('quotes exact output backward and pads only the intermediate amounts', async () => {
    // Hop 2 needs 1000/2+1 = 501 USDC, padded by 0.5% (rounded up) to 504; hop 1 needs 504/2+1 = 253 WETH.
    expect(await quoteRoute(client, v4, hops, { mode: 'exactOut', amount: 1000n, hookData: [], padBps: 50 })).toEqual([253n, 504n, 1000n])
  })

  it('tells which hop failed', async () => {
    const broken = resolveRoute([wethUsdc, v2(USDC, 'USDC', DAI, 'DAI', 'broken')], v4, WETH)
    await expect(quoteRoute(client, v4, broken, { mode: 'exactIn', amount: 1n, hookData: [], padBps: 0 }))
      .rejects.toMatchObject({ hop: 1, message: 'Pool 2: no liquidity' })
    await expect(quoteRoute(client, v4, broken, { mode: 'exactIn', amount: 1n, hookData: [], padBps: 0 })).rejects.toBeInstanceOf(RouteQuoteError)
  })
})

describe('buildRoutePlan', () => {
  it('exact input, same version family: the first hop pays from the user, the next spends the router balance', () => {
    const hops = resolveRoute([wethUsdc, wethUsdc], v4, WETH)
    const p = buildRoutePlan(hops, v4, intent(hops, { limit: 990n }))
    expect(names(p)).toEqual(['V3_SWAP_EXACT_IN', 'V3_SWAP_EXACT_IN'])
    expect(p.value).toBe(0n)
    const [r1, a1, m1, , u1] = decodeAbiParameters(V23, p.inputs[0])
    const [r2, a2, m2, , u2] = decodeAbiParameters(V23, p.inputs[1])
    expect([r1, a1, m1, u1]).toEqual([TWO, 1000n, 0n, true])
    expect([r2, a2, m2, u2]).toEqual([ONE, CONTRACT_BALANCE, 990n, false])
  })

  it('exact input, mixed v2 → v3 → v4: v4 settles the router balance and swaps the open credit', () => {
    const hops = resolveRoute([usdcDai, v3(DAI, 'DAI', TKA, 'TKA'), tkaUsdc], v4, USDC)
    const p = buildRoutePlan(hops, v4, intent(hops, { limit: 7000n, hookData: ['0x', '0x', '0xbeef'] }))
    expect(names(p)).toEqual(['V2_SWAP_EXACT_IN', 'V3_SWAP_EXACT_IN', 'V4_SWAP(SETTLE,SWAP_EXACT_IN_SINGLE,TAKE)'])
    const [, , , path] = decodeAbiParameters(V2P, p.inputs[0])
    expect(path).toEqual([USDC, DAI])
    const [settle, swap, take] = v4Params(p.inputs[2])
    expect(decodeAbiParameters(SETTLE, settle)).toEqual([TKA, CONTRACT_BALANCE, false])
    expect(swap).toContain('beef')
    expect(decodeAbiParameters(TAKE, take)).toEqual([USDC, ONE, OPEN_DELTA])
  })

  it('exact input paying ETH into a v4 pool sends the value and sweeps unspent ETH', () => {
    const hops = resolveRoute([ethTka, tkaUsdc], v4, zeroAddress)
    const p = buildRoutePlan(hops, v4, intent(hops))
    expect(names(p)).toEqual(['V4_SWAP(SETTLE,SWAP_EXACT_IN_SINGLE,TAKE)', 'V4_SWAP(SETTLE,SWAP_EXACT_IN_SINGLE,TAKE)', 'SWEEP'])
    expect(p.value).toBe(1000n)
    expect(decodeAbiParameters(SETTLE, v4Params(p.inputs[0])[0])).toEqual([zeroAddress, 1000n, false])
    expect(decodeAbiParameters(SWEEP, p.inputs[2])).toEqual([zeroAddress, ONE, 0n])
  })

  it('pays native as WETH: wraps first, unwraps leftovers at the end; receives native by unwrapping the output', () => {
    const hops = resolveRoute([wethUsdc, wethUsdc], v4, WETH)
    const p = buildRoutePlan(hops, v4, intent(hops, { payNative: true, receiveNative: true, limit: 990n }))
    expect(names(p)).toEqual(['WRAP_ETH', 'V3_SWAP_EXACT_IN', 'V3_SWAP_EXACT_IN', 'UNWRAP_WETH', 'UNWRAP_WETH'])
    expect(p.value).toBe(1000n)
    expect(decodeAbiParameters(ADDR_UINT, p.inputs[0])).toEqual([TWO, 1000n])
    expect(decodeAbiParameters(V23, p.inputs[1])[4]).toBe(false)
    expect(decodeAbiParameters(V23, p.inputs[2])[0]).toBe(TWO)
    expect(decodeAbiParameters(ADDR_UINT, p.inputs[3])).toEqual([ONE, 990n])
    expect(decodeAbiParameters(ADDR_UINT, p.inputs[4])).toEqual([ONE, 0n])
  })

  it('bridges between hops: unwraps WETH into a v4 ETH pool and wraps v4 ETH into a WETH pool', () => {
    const into = resolveRoute([wethUsdc, ethTka], v4, USDC)
    expect(names(buildRoutePlan(into, v4, intent(into)))).toEqual(['V3_SWAP_EXACT_IN', 'UNWRAP_WETH', 'V4_SWAP(SETTLE,SWAP_EXACT_IN_SINGLE,TAKE)'])
    const out = resolveRoute([ethTka, wethUsdc], v4, TKA)
    const p = buildRoutePlan(out, v4, intent(out))
    expect(names(p)).toEqual(['V4_SWAP(SETTLE,SWAP_EXACT_IN_SINGLE,TAKE)', 'WRAP_ETH', 'V3_SWAP_EXACT_IN'])
    expect(decodeAbiParameters(ADDR_UINT, p.inputs[1])).toEqual([TWO, CONTRACT_BALANCE])
  })

  it('exact output buys each padded amount, caps each hop by the previous one and sweeps the intermediates', () => {
    const hops = resolveRoute([wethUsdc, usdcDai, v3(DAI, 'DAI', TKA, 'TKA')], v4, WETH)
    const amounts = [130n, 260n, 510n, 1000n]
    const p = buildRoutePlan(hops, v4, intent(hops, { mode: 'exactOut', amounts, limit: 140n }))
    expect(names(p)).toEqual(['V3_SWAP_EXACT_OUT', 'V2_SWAP_EXACT_OUT', 'V3_SWAP_EXACT_OUT', 'SWEEP', 'SWEEP'])
    expect(p.value).toBe(0n)
    const [r1, out1, max1, , u1] = decodeAbiParameters(V23, p.inputs[0])
    expect([r1, out1, max1, u1]).toEqual([TWO, 260n, 140n, true])
    const [r2, out2, max2, , u2] = decodeAbiParameters(V2P, p.inputs[1])
    expect([r2, out2, max2, u2]).toEqual([TWO, 510n, 260n, false])
    const [r3, out3, max3] = decodeAbiParameters(V23, p.inputs[2])
    expect([r3, out3, max3]).toEqual([ONE, 1000n, 510n])
    expect(decodeAbiParameters(SWEEP, p.inputs[3])).toEqual([USDC, ONE, 0n])
    expect(decodeAbiParameters(SWEEP, p.inputs[4])).toEqual([DAI, ONE, 0n])
  })

  it('exact output through v4 swaps first, then settles the open debt', () => {
    const hops = resolveRoute([wethUsdc, tkaUsdc], v4, WETH)
    const p = buildRoutePlan(hops, v4, intent(hops, { mode: 'exactOut', amounts: [10n, 20n, 30n], limit: 11n }))
    expect(names(p)).toEqual(['V3_SWAP_EXACT_OUT', 'V4_SWAP(SWAP_EXACT_OUT_SINGLE,SETTLE,TAKE)', 'SWEEP'])
    const [, settle, take] = v4Params(p.inputs[1])
    expect(decodeAbiParameters(SETTLE, settle)).toEqual([USDC, OPEN_DELTA, false])
    expect(decodeAbiParameters(TAKE, take)).toEqual([TKA, ONE, OPEN_DELTA])
  })

  it('refuses native payment or receipt when the route does not start or end in WETH', () => {
    const hops = resolveRoute([usdcDai], v4, USDC)
    expect(() => buildRoutePlan(hops, v4, intent(hops, { payNative: true }))).toThrow('starts from the wrapped native')
    expect(() => buildRoutePlan(hops, v4, intent(hops, { receiveNative: true }))).toThrow('ends in the wrapped native')
  })

  it('needs one amount per hop boundary', () => {
    const hops = resolveRoute([usdcDai], v4, USDC)
    expect(() => buildRoutePlan(hops, v4, intent(hops, { amounts: [1n] }))).toThrow('amounts')
  })
})

