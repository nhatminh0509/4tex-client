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
import { buildSwapPlan } from '../../src/pools/swap'
import { buildRoutePlan, paysNative, quoteRoute, resolveRoute, type RouteHop } from '../../src/pools/route'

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
let v3: PoolRef
let v2: PoolRef
let v4Eth: PoolRef

const write = async (req: unknown) => {
  const hash = await env.client.writeContract(req as Parameters<typeof env.client.writeContract>[0])
  const receipt = await env.client.waitForTransactionReceipt({ hash })
  expect(receipt.status).toBe('success')
  return receipt
}

/** What the Universal Router holds of every token the routes touch; all must be zero after a swap. */
const routerHoldings = async () => {
  const router = env.v4.universalRouter
  const bal = (token: Address) => pub.readContract({ address: token, abi: erc20, functionName: 'balanceOf', args: [router] })
  return { eth: await pub.getBalance({ address: router }), weth: await bal(WETH), usdc: await bal(USDC), tka: await bal(env.tA) }
}
const EMPTY = { eth: 0n, weth: 0n, usdc: 0n, tka: 0n }

/** Quote, approve the first token, simulate and send one route with the app's own modules. */
async function swapRoute(refs: PoolRef[], start: Address, o: { mode: SwapMode; amount: bigint; payNative?: boolean; receiveNative?: boolean }) {
  const { v4 } = env
  const hops: RouteHop[] = resolveRoute(refs, v4, start)
  const hookData = hops.map(() => '0x' as const)
  const amounts = await quoteRoute(pub, v4, hops, { mode: o.mode, amount: o.amount, hookData, padBps: SLIPPAGE_BPS })
  const n = hops.length
  const limit = o.mode === 'exactIn' ? applySlippage(amounts[n], 'exactIn', SLIPPAGE_BPS) : applySlippage(amounts[0], 'exactOut', SLIPPAGE_BPS)
  const intent = { mode: o.mode, amounts, limit, hookData, payNative: !!o.payNative, receiveNative: !!o.receiveNative }
  const spend = paysNative(hops, intent) ? zeroAddress : hops[0].tokenIn.address
  const receive = o.receiveNative ? zeroAddress : hops[n - 1].tokenOut.address
  const maxIn = o.mode === 'exactIn' ? o.amount : limit

  const steps = await pendingApprovals(pub, v4, spend, user, maxIn, 'token')
  for (const step of steps) await write({ ...step.request, account: env.account, chain: base })

  const call = executeCall(v4, buildRoutePlan(hops, v4, intent), deadlineIn(20))
  await pub.simulateContract({ ...call, account: user })
  const receipt = await write({ ...call, account: env.account, chain: base })
  return {
    hops, amounts, limit, approvals: steps.length,
    deltaIn: (await userDelta(pub, receipt, spend, user))!,
    deltaOut: (await userDelta(pub, receipt, receive, user))!,
  }
}

beforeAll(async () => {
  env = await setupFork(RPC)
  pub = env.client as unknown as PublicClient
  user = env.account.address
  v3 = await detectPool(pub, env.v4, V3_WETH_USDC_500)
  v2 = await detectPool(pub, env.v4, V2_WETH_USDC)
  // The test pools have no PositionManager position, so detectPool cannot find their key; build the ref directly.
  const [t0, t1] = await Promise.all([fetchTokenInfo(pub, base, env.ethPool.currency0), fetchTokenInfo(pub, base, env.ethPool.currency1)])
  v4Eth = { version: 'v4', chainId: base.id, id: env.ethPoolId, key: env.ethPool, token0: t0, token1: t1, source: 'test' }

  // Some USDC to start the v3 → v4 route from, bought with the single-pool swap.
  const plan = buildSwapPlan(v3, {
    zeroForOne: true, mode: 'exactIn', amount: parseEther('2'), limit: 0n, hookData: '0x', recipient: user, payNative: true, receiveNative: false,
  })
  await write({ ...executeCall(env.v4, plan, deadlineIn(20)), account: env.account, chain: base })
})

describe('fork: resolveRoute on real pools', () => {
  it('chains v4 TKA → ETH, wraps into v3 WETH → USDC, then v2 USDC → WETH', () => {
    const hops = resolveRoute([v4Eth, v3, v2], env.v4, env.tA)
    expect(hops.map((h) => [h.tokenIn.symbol, h.tokenOut.symbol, h.bridge])).toEqual([
      ['TKA', 'ETH', undefined], ['WETH', 'USDC', 'wrap'], ['USDC', 'WETH', undefined],
    ])
  })
})

describe('fork: v3 → v4 route (USDC → WETH, unwrap, ETH → TKA)', () => {
  it('exact input matches the quote, needs only the USDC approval and leaves the router empty', async () => {
    const amount = parseUnits('500', 6)
    const r = await swapRoute([v3, v4Eth], USDC, { mode: 'exactIn', amount })
    expect(r.hops[1].bridge).toBe('unwrap')
    expect(r.deltaIn).toBe(-amount)
    expect(r.deltaOut).toBe(r.amounts[2])
    expect(r.deltaOut).toBeGreaterThanOrEqual(r.limit)
    expect(await routerHoldings()).toEqual(EMPTY)
  })

  it('exact output delivers the exact TKA, spends at most the maximum and sweeps the padded ETH back', async () => {
    const want = parseEther('0.05')
    const r = await swapRoute([v3, v4Eth], USDC, { mode: 'exactOut', amount: want })
    expect(r.deltaOut).toBe(want)
    expect(-r.deltaIn).toBeLessThanOrEqual(r.limit)
    expect(await routerHoldings()).toEqual(EMPTY)
  })
})

describe('fork: v4(ETH) → v3(WETH) → v2 route (TKA → ETH, wrap, WETH → USDC → WETH)', () => {
  it('exact input matches the quote and leaves the router empty', async () => {
    const amount = parseEther('0.2')
    const r = await swapRoute([v4Eth, v3, v2], env.tA, { mode: 'exactIn', amount })
    expect(r.deltaIn).toBe(-amount)
    expect(r.deltaOut).toBe(r.amounts[3])
    expect(await routerHoldings()).toEqual(EMPTY)
  })

  it('exact output delivers at least the WETH asked for, within the maximum in, and leaves the router empty', async () => {
    const want = parseEther('0.1')
    const r = await swapRoute([v4Eth, v3, v2], env.tA, { mode: 'exactOut', amount: want })
    // The router's V2 module can deliver a hair more than asked for exact output, never less.
    expect(r.deltaOut).toBeGreaterThanOrEqual(want)
    expect(-r.deltaIn).toBeLessThanOrEqual(r.limit)
    expect(await routerHoldings()).toEqual(EMPTY)
  })
})

describe('fork: native currency at both ends (ETH → v2 USDC → v3 → ETH)', () => {
  it('exact input wraps the ETH paid and unwraps the ETH received, with no approval', async () => {
    const amount = parseEther('0.3')
    const r = await swapRoute([v2, v3], WETH, { mode: 'exactIn', amount, payNative: true, receiveNative: true })
    expect(r.approvals).toBe(0)
    // Paid and received are both ETH, so the wallet sees one net change: what the route returned minus what it
    // took. Its sign is up to the market: the fork follows live Base, where the v2 and v3 prices can drift far
    // enough apart that the round trip earns, so the check is that the net is exactly the quoted one.
    expect(r.deltaIn).toBe(r.amounts[2] - amount)
    expect(r.deltaIn).toBeGreaterThan(-amount)
    expect(r.deltaIn).toBeGreaterThanOrEqual(r.limit - amount)
    expect(await routerHoldings()).toEqual(EMPTY)
  })

  it('exact output returns the unspent ETH and leaves the router empty', async () => {
    const want = parseEther('0.1')
    const r = await swapRoute([v2, v3], WETH, { mode: 'exactOut', amount: want, payNative: true, receiveNative: true })
    expect(r.approvals).toBe(0)
    // Net ETH change = received (want) - paid. Paying exactly the quoted input, not the maximum sent along,
    // shows the unspent ETH came back; paid never exceeds the maximum in.
    expect(r.deltaIn).toBe(want - r.amounts[0])
    expect(r.deltaIn).toBeGreaterThanOrEqual(want - r.limit)
    expect(await routerHoldings()).toEqual(EMPTY)
  })
})
