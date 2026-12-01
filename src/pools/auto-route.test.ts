import { describe, expect, it, vi } from 'vitest'
import { getAddress, zeroAddress, type Address, type Hex, type PublicClient } from 'viem'
import { base } from 'viem/chains'
import { getV4Chain } from '../v4/chains'
import type { PoolRef } from './pool-ref'
import type { PoolStateView } from './swap'
import { quotePool } from './swap'
import { findPaths, preselect, rankRoutes, resolvePaths, routeId, spotOutPerIn, type QuotedRoute } from './auto-route'
import { quoteRoute, resolveRoute } from './route'

vi.mock('./swap', () => ({
  // A fake quoter: every hop doubles the input (exactIn) or needs half the output plus one (exactOut).
  quotePool: vi.fn(async (_c: unknown, _v: unknown, _ref: PoolRef, a: { mode: string; amount: bigint }) =>
    ({ amount: a.mode === 'exactIn' ? a.amount * 2n : a.amount / 2n + 1n })),
}))

const v4 = getV4Chain(base.id)
const WETH = getAddress('0x4200000000000000000000000000000000000006')
const USDC = getAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
const DAI = getAddress('0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb')
const T = (n: number) => getAddress(`0x${n.toString(16).padStart(40, '0')}`)

let nextId = 1
const tok = (address: Address) => ({ address, symbol: address.slice(0, 6), decimals: 18 })
const pair = (a: Address, b: Address) => (BigInt(a) < BigInt(b) ? { token0: tok(a), token1: tok(b) } : { token0: tok(b), token1: tok(a) })
const v2 = (a: Address, b: Address): PoolRef => ({ version: 'v2', chainId: base.id, id: T(0xb000 + nextId++), source: 'test', ...pair(a, b) })
const v3 = (a: Address, b: Address): PoolRef =>
  ({ version: 'v3', chainId: base.id, id: T(0xc000 + nextId++), fee: 500, tickSpacing: 10, source: 'test', ...pair(a, b) })
const v4Pool = (a: Address, b: Address): PoolRef => {
  const p = pair(a, b)
  return {
    version: 'v4', chainId: base.id, id: `0x${(nextId++).toString(16).padStart(64, '0')}` as Hex, source: 'test', ...p,
    key: { currency0: p.token0.address, currency1: p.token1.address, fee: 3000, tickSpacing: 60, hooks: zeroAddress },
  }
}

const ids = (r: { paths: { pools: PoolRef[] }[] }) => r.paths.map((p) => p.pools.map((x) => x.id))

describe('findPaths', () => {
  it('finds one direct pool, and two parallel pools between the same tokens', () => {
    const a = v3(WETH, USDC)
    expect(ids(findPaths([a], v4, WETH, USDC))).toEqual([[a.id]])
    const b = v2(WETH, USDC)
    expect(ids(findPaths([a, b], v4, WETH, USDC))).toEqual([[a.id], [b.id]])
  })

  it('lists fewest hops first, up to four hops and never five', () => {
    const p = [v2(T(1), T(2)), v2(T(2), T(3)), v2(T(3), T(4)), v2(T(4), T(5)), v2(T(5), T(6)), v2(T(1), T(4))]
    expect(ids(findPaths(p, v4, T(1), T(5)))).toEqual([[p[5].id, p[3].id], [p[0].id, p[1].id, p[2].id, p[3].id]])
    expect(findPaths(p, v4, T(1), T(6)).paths.map((x) => x.pools.length)).toEqual([3])
    expect(findPaths(p.slice(0, 5), v4, T(1), T(6)).paths).toEqual([])
  })

  it('uses each pool once and never goes back through a token', () => {
    const ab = v2(T(1), T(2))
    const ab2 = v3(T(1), T(2))
    const bc = v2(T(2), T(3))
    const found = findPaths([ab, ab2, bc], v4, T(1), T(3))
    expect(ids(found)).toEqual([[ab.id, bc.id], [ab2.id, bc.id]])
  })

  it('counts native currency and its wrapped token as one token at both ends', () => {
    const ethUsdc = v4Pool(zeroAddress, USDC)
    const wethUsdc = v3(WETH, USDC)
    const fromWeth = findPaths([ethUsdc, wethUsdc], v4, WETH, USDC)
    expect(fromWeth.paths.map((p) => [p.start, p.pools[0].id])).toEqual([[WETH, wethUsdc.id], [zeroAddress, ethUsdc.id]])
    const toWeth = findPaths([ethUsdc, wethUsdc], v4, USDC, WETH)
    expect(ids(toWeth)).toEqual([[ethUsdc.id], [wethUsdc.id]])
    expect(findPaths([ethUsdc], v4, zeroAddress, WETH).paths).toEqual([])
  })

  it('wraps or unwraps between hops', () => {
    const daiWeth = v2(DAI, WETH)
    const ethUsdc = v4Pool(zeroAddress, USDC)
    const found = findPaths([daiWeth, ethUsdc], v4, DAI, USDC)
    expect(ids(found)).toEqual([[daiWeth.id, ethUsdc.id]])
    expect(resolveRoute(found.paths[0].pools, v4, DAI)[1].bridge).toBe('unwrap')
  })

  it('returns only routes resolveRoute accepts', () => {
    const p = [v2(WETH, USDC), v4Pool(zeroAddress, USDC), v3(USDC, DAI), v2(DAI, WETH), v4Pool(zeroAddress, DAI), v2(T(9), DAI)]
    for (const [a, b] of [[WETH, DAI], [zeroAddress, T(9)], [USDC, T(9)], [T(9), WETH]] as const) {
      const found = findPaths(p, v4, a, b)
      expect(found.paths.length).toBeGreaterThan(0)
      for (const path of found.paths) expect(() => resolveRoute(path.pools, v4, path.start)).not.toThrow()
      expect(resolvePaths(found.paths, v4)).toHaveLength(found.paths.length)
    }
  })

  it('stops at the route limit and says so', () => {
    const p = Array.from({ length: 30 }, () => v2(T(1), T(2)))
    const found = findPaths(p, v4, T(1), T(2), { maxPaths: 10 })
    expect(found.paths).toHaveLength(10)
    expect(found.truncated).toBe(true)
  })
})

describe('spot rates and preselect', () => {
  const v2State = (reserve0: bigint, reserve1: bigint): PoolStateView => ({ version: 'v2', reserve0, reserve1, blockNumber: 1n })
  const v3State = (sqrtPriceX96: bigint): PoolStateView =>
    ({ version: 'v3', sqrtPriceX96, tick: 0, liquidity: 1n, feeProtocol: 0, blockNumber: 1n })

  it('reads the spot rate after the fee', () => {
    const p = v2(T(1), T(2))
    expect(spotOutPerIn(p, v2State(100n, 400n), true)).toBeCloseTo(4 * 0.997)
    expect(spotOutPerIn(p, v2State(100n, 400n), false)).toBeCloseTo(0.25 * 0.997)
    expect(spotOutPerIn(p, v2State(0n, 400n), true)).toBe(0)
    const q = v3(T(1), T(2))
    expect(spotOutPerIn(q, v3State(2n ** 97n), true)).toBeCloseTo(4 * 0.9995)
    expect(spotOutPerIn(q, v3State(0n), true)).toBe(0)
  })

  it('drops routes through empty pools and keeps the best spot rates when over the limit', () => {
    const pools = [v2(T(1), T(2)), v2(T(1), T(2)), v2(T(1), T(2)), v2(T(1), T(2))]
    const states = new Map<string, PoolStateView>([
      [pools[0].id, v2State(100n, 100n)], [pools[1].id, v2State(100n, 300n)], [pools[2].id, v2State(0n, 0n)], [pools[3].id, v2State(100n, 200n)],
    ])
    const routes = resolvePaths(findPaths(pools, v4, T(1), T(2)).paths, v4)
    const stateOf = (r: PoolRef) => states.get(r.id)
    expect(preselect(routes, stateOf).map((r) => r.hops[0].ref.id)).toEqual([pools[0].id, pools[1].id, pools[3].id])
    expect(preselect(routes, stateOf, 2).map((r) => r.hops[0].ref.id)).toEqual([pools[1].id, pools[3].id])
  })
})

describe('rankRoutes', () => {
  const routes = resolvePaths(findPaths([v2(T(1), T(2)), v3(T(1), T(2)), v2(T(1), T(3)), v2(T(3), T(2))], v4, T(1), T(2)).paths, v4)
  const q = (i: number, amounts?: bigint[]): QuotedRoute => (amounts ? { ...routes[i], amounts } : { ...routes[i], error: new Error('x') })

  it('puts the most out first for exactIn, fewer hops first on a tie, failures last', () => {
    const ranked = rankRoutes([q(0, [100n, 90n]), q(1, [100n, 100n]), q(2, [100n, 120n, 100n]), q(0)], 'exactIn')
    expect(ranked.map((r) => [routeId(r.hops), r.diffBps])).toEqual([
      [routeId(routes[1].hops), 0], [routeId(routes[2].hops), 0], [routeId(routes[0].hops), 1000], [routeId(routes[0].hops), undefined],
    ])
  })

  it('puts the least in first for exactOut', () => {
    const ranked = rankRoutes([q(0, [110n, 100n]), q(1, [100n, 100n])], 'exactOut')
    expect(ranked.map((r) => r.diffBps)).toEqual([0, 1000])
    expect(ranked[0].hops[0].ref.id).toBe(routes[1].hops[0].ref.id)
  })
})

describe('quoteRoute cache', () => {
  it('quotes a hop shared by two routes once', async () => {
    const mocked = vi.mocked(quotePool)
    mocked.mockClear()
    const ab = v2(T(1), T(2))
    const routes = resolvePaths(findPaths([ab, v2(T(2), T(3)), v3(T(2), T(3))], v4, T(1), T(3)).paths, v4)
    expect(routes).toHaveLength(2)
    const cache = new Map<string, Promise<bigint>>()
    const client = {} as PublicClient
    const args = { mode: 'exactIn' as const, amount: 10n, hookData: [], padBps: 0, cache }
    const amounts = await Promise.all(routes.map((r) => quoteRoute(client, v4, r.hops, args)))
    expect(amounts).toEqual([[10n, 20n, 40n], [10n, 20n, 40n]])
    expect(mocked.mock.calls.filter((c) => (c[2] as PoolRef).id === ab.id)).toHaveLength(1)
    expect(mocked).toHaveBeenCalledTimes(3)
  })
})
