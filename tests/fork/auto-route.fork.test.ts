import { beforeAll, describe, expect, it } from 'vitest'
import { getAddress, parseAbi, parseEther, parseUnits, zeroAddress, type Address, type PublicClient } from 'viem'
import { base } from 'viem/chains'
import { setupFork } from './setup-fork'
import { pendingApprovals } from '../../src/v4/approvals'
import { applySlippage, type SwapMode } from '../../src/v4/router'
import { deadlineIn, executeCall } from '../../src/v4/execute'
import { userDelta } from '../../src/v4/result'
import { fetchTokenInfo } from '../../src/v4/tokens'
import { detectPool, type PoolRef } from '../../src/pools/pool-ref'
import { readPoolStateFor, type PoolStateView } from '../../src/pools/swap'
import { buildRoutePlan, paysNative, quoteRoute } from '../../src/pools/route'
import { findPaths, preselect, rankRoutes, resolvePaths, type QuotedRoute, type RankedRoute } from '../../src/pools/auto-route'

// The Smart swap flow end to end on a Base fork: find every route through a whitelist, quote them with a shared
// cache, rank them, and swap the best one through the Universal Router.

const RPC = process.env.FORK_ANVIL_URL
if (!RPC) throw new Error('FORK_ANVIL_URL is not set; run `npm run test:fork`')

const WETH = getAddress('0x4200000000000000000000000000000000000006')
const USDC = getAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
const V3_WETH_USDC_500 = getAddress('0xd0b53D9277642d899DF5C87A3966A349A798F224')
const V2_WETH_USDC = getAddress('0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C')
const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)'])
const SLIPPAGE_BPS = 50

let env: Awaited<ReturnType<typeof setupFork>>
let pub: PublicClient
let user: Address
let whitelist: PoolRef[]

const write = async (req: unknown) => {
  const hash = await env.client.writeContract(req as Parameters<typeof env.client.writeContract>[0])
  const receipt = await env.client.waitForTransactionReceipt({ hash })
  expect(receipt.status).toBe('success')
  return receipt
}

const routerHoldings = async () => {
  const router = env.v4.universalRouter
  const bal = (token: Address) => pub.readContract({ address: token, abi: erc20, functionName: 'balanceOf', args: [router] })
  return { eth: await pub.getBalance({ address: router }), weth: await bal(WETH), usdc: await bal(USDC), tka: await bal(env.tA) }
}
const EMPTY = { eth: 0n, weth: 0n, usdc: 0n, tka: 0n }

/** Finds, quotes and ranks every route between two tokens through the whitelist, as the Smart swap page does. */
async function rank(tokenIn: Address, tokenOut: Address, mode: SwapMode, amount: bigint) {
  const { v4 } = env
  const { paths } = findPaths(whitelist, v4, tokenIn, tokenOut)
  const states = new Map<string, PoolStateView>()
  for (const ref of whitelist) states.set(ref.id.toLowerCase(), await readPoolStateFor(pub, v4, ref))
  const candidates = preselect(resolvePaths(paths, v4), (ref) => states.get(ref.id.toLowerCase()))
  const cache = new Map<string, Promise<bigint>>()
  const quoted: QuotedRoute[] = []
  for (const c of candidates) {
    const hookData = c.hops.map(() => '0x' as const)
    try {
      quoted.push({ ...c, amounts: await quoteRoute(pub, v4, c.hops, { mode, amount, hookData, padBps: SLIPPAGE_BPS, cache }) })
    } catch (error) {
      quoted.push({ ...c, error })
    }
  }
  return { ranked: rankRoutes(quoted, mode), cache, hopCount: candidates.reduce((s, c) => s + c.hops.length, 0) }
}

/** Swaps a ranked route with the app's own modules, and returns what the wallet paid and received. */
async function swap(route: RankedRoute, mode: SwapMode, o: { payNative?: boolean } = {}) {
  const { hops, amounts } = route
  const n = hops.length
  const limit = mode === 'exactIn' ? applySlippage(amounts![n], 'exactIn', SLIPPAGE_BPS) : applySlippage(amounts![0], 'exactOut', SLIPPAGE_BPS)
  const intent = { mode, amounts: amounts!, limit, hookData: hops.map(() => '0x' as const), payNative: !!o.payNative, receiveNative: false }
  const spend = paysNative(hops, intent) ? zeroAddress : hops[0].tokenIn.address
  const maxIn = mode === 'exactIn' ? amounts![0] : limit
  for (const step of await pendingApprovals(pub, env.v4, spend, user, maxIn, 'token')) await write({ ...step.request, account: env.account, chain: base })
  const call = executeCall(env.v4, buildRoutePlan(hops, env.v4, intent), deadlineIn(20))
  await pub.simulateContract({ ...call, account: user })
  const receipt = await write({ ...call, account: env.account, chain: base })
  return {
    limit,
    deltaIn: (await userDelta(pub, receipt, spend, user))!,
    deltaOut: (await userDelta(pub, receipt, hops[n - 1].tokenOut.address, user))!,
  }
}

beforeAll(async () => {
  env = await setupFork(RPC)
  pub = env.client as unknown as PublicClient
  user = env.account.address
  const v3 = await detectPool(pub, env.v4, V3_WETH_USDC_500)
  const v2 = await detectPool(pub, env.v4, V2_WETH_USDC)
  // The test pool has no PositionManager position, so detectPool cannot find its key; build the ref directly.
  const [t0, t1] = await Promise.all([fetchTokenInfo(pub, base, env.ethPool.currency0), fetchTokenInfo(pub, base, env.ethPool.currency1)])
  const v4Eth: PoolRef = { version: 'v4', chainId: base.id, id: env.ethPoolId, key: env.ethPool, token0: t0, token1: t1, source: 'test' }
  whitelist = [v3, v2, v4Eth]
})

describe('fork: Smart swap WETH → USDC through two parallel pools', () => {
  it('ranks both routes and puts the one with more USDC first, as its own uncached quote says', async () => {
    const amount = parseEther('1')
    const { ranked } = await rank(WETH, USDC, 'exactIn', amount)
    expect(ranked.map((r) => r.hops.map((h) => h.ref.version))).toHaveLength(2)
    expect(ranked.every((r) => r.amounts)).toBe(true)
    const outs = ranked.map((r) => r.amounts![1])
    expect(outs[0]).toBeGreaterThanOrEqual(outs[1])
    expect(ranked[0].diffBps).toBe(0)
    const alone = await quoteRoute(pub, env.v4, ranked[0].hops, { mode: 'exactIn', amount, hookData: ['0x'], padBps: SLIPPAGE_BPS })
    expect(alone).toEqual(ranked[0].amounts)
  })

  it('swaps the best route for exact input, paying ETH, and leaves the router empty', async () => {
    const amount = parseEther('0.5')
    const { ranked } = await rank(WETH, USDC, 'exactIn', amount)
    const r = await swap(ranked[0], 'exactIn', { payNative: true })
    expect(r.deltaOut).toBe(ranked[0].amounts![1])
    expect(await routerHoldings()).toEqual(EMPTY)
  })

  it('swaps the best route for exact output and leaves the router empty', async () => {
    const want = parseUnits('300', 6)
    const { ranked } = await rank(WETH, USDC, 'exactOut', want)
    expect(ranked[0].amounts![0]).toBeLessThanOrEqual(ranked[1].amounts![0])
    const r = await swap(ranked[0], 'exactOut', { payNative: true })
    expect(r.deltaOut).toBe(want)
    expect(await routerHoldings()).toEqual(EMPTY)
  })
})

describe('fork: Smart swap TKA → USDC through the v4 ETH pool, then a wrap', () => {
  it('quotes the shared first hop once and swaps the best route, leaving the router empty', async () => {
    const amount = parseEther('0.2')
    const { ranked, cache, hopCount } = await rank(env.tA, USDC, 'exactIn', amount)
    expect(ranked).toHaveLength(2)
    expect(ranked.every((r) => r.hops[0].ref.version === 'v4' && r.hops[1].bridge === 'wrap')).toBe(true)
    // Two routes of two hops each share the v4 hop: three quotes, not four.
    expect(hopCount).toBe(4)
    expect(cache.size).toBe(3)
    const r = await swap(ranked[0], 'exactIn')
    expect(r.deltaIn).toBe(-amount)
    expect(r.deltaOut).toBe(ranked[0].amounts![2])
    expect(await routerHoldings()).toEqual(EMPTY)
  })
})
