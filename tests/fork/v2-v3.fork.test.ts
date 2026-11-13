import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { getAddress, parseAbi, parseEther, parseUnits, type Abi, type Hex, type PublicClient } from 'viem'
import { base } from 'viem/chains'
import { createForkAccount, type ForkClient } from './setup-fork'
import { getV4Chain } from '../../src/v4/chains'
import { pendingApprovals } from '../../src/v4/approvals'
import { applySlippage, type SwapMode } from '../../src/v4/router'
import { deadlineIn, executeCall } from '../../src/v4/execute'
import { userDelta } from '../../src/v4/result'
import { detectPool, type PoolRef } from '../../src/pools/pool-ref'
import { NATIVE, buildSwapPlan, poolSwapEvents, quotePool, swapTokens } from '../../src/pools/swap'

const RPC = process.env.FORK_ANVIL_URL
if (!RPC) throw new Error('FORK_ANVIL_URL is not set; run `npm run test:fork`')

const WETH = getAddress('0x4200000000000000000000000000000000000006')
const USDC = getAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
const V3_WETH_USDC_500 = getAddress('0xd0b53D9277642d899DF5C87A3966A349A798F224')
const V2_WETH_USDC = getAddress('0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C')
const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function deposit() payable'])

const v4 = getV4Chain(base.id)
let client: ForkClient
let pub: PublicClient
let user: `0x${string}`
let v3: PoolRef
let v2: PoolRef

const write = async (req: unknown) => {
  const hash = await client.writeContract(req as Parameters<ForkClient['writeContract']>[0])
  const receipt = await client.waitForTransactionReceipt({ hash })
  expect(receipt.status).toBe('success')
  return receipt
}

const routerHoldings = async () => ({
  eth: await pub.getBalance({ address: v4.universalRouter }),
  weth: await pub.readContract({ address: WETH, abi: erc20, functionName: 'balanceOf', args: [v4.universalRouter] }),
})

/** Quote, approve, simulate and send one swap with the app's own modules. */
async function swap(ref: PoolRef, o: { zeroForOne: boolean; mode: SwapMode; amount: bigint; payNative?: boolean; receiveNative?: boolean }) {
  const payNative = !!o.payNative
  const receiveNative = !!o.receiveNative
  const { tokenIn, tokenOut } = swapTokens(ref, o.zeroForOne)
  const spend = payNative ? NATIVE : tokenIn
  const receive = receiveNative ? NATIVE : tokenOut
  const quote = await quotePool(pub, v4, ref, { zeroForOne: o.zeroForOne, mode: o.mode, amount: o.amount, hookData: '0x' })
  const limit = applySlippage(quote.amount, o.mode, 50)
  const maxIn = o.mode === 'exactIn' ? o.amount : limit

  for (const step of await pendingApprovals(pub, v4, spend, user, maxIn, 'token')) {
    await write({ ...step.request, account: client.account, chain: base })
  }
  const plan = buildSwapPlan(ref, { zeroForOne: o.zeroForOne, mode: o.mode, amount: o.amount, limit, hookData: '0x', recipient: user, payNative, receiveNative })
  const call = executeCall(v4, plan, deadlineIn(20))
  await pub.simulateContract({ ...call, account: user })
  const receipt = await write({ ...call, account: client.account, chain: base })
  return {
    receipt, quote, limit,
    deltaIn: (await userDelta(pub, receipt, spend, user))!,
    deltaOut: (await userDelta(pub, receipt, receive, user))!,
    events: poolSwapEvents(ref, v4, receipt),
  }
}

beforeAll(async () => {
  const fork = await createForkAccount(RPC)
  client = fork.client
  pub = fork.client as unknown as PublicClient
  user = fork.account.address
  v3 = await detectPool(pub, v4, V3_WETH_USDC_500)
  v2 = await detectPool(pub, v4, V2_WETH_USDC)
})

describe('fork: v2/v3 pool detection', () => {
  it('detects the v3 pool and the v2 pair from their addresses', () => {
    expect(v3).toMatchObject({ version: 'v3', id: V3_WETH_USDC_500, fee: 500, tickSpacing: 10 })
    expect(v3.token0.symbol).toBe('WETH')
    expect(v3.token1.symbol).toBe('USDC')
    expect(v2).toMatchObject({ version: 'v2', id: V2_WETH_USDC })
  })

  it('rejects a token address and a pool-shaped contract the factory did not create', async () => {
    await expect(detectPool(pub, v4, USDC)).rejects.toThrow(/not a Uniswap v2 or v3 pool/)
    const art = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../test-fork/out/FakeV3Pool.sol/FakeV3Pool.json'), 'utf8')) as { abi: Abi; bytecode: { object: Hex } }
    const hash = await client.deployContract({ abi: art.abi, bytecode: art.bytecode.object, args: [WETH, USDC], account: client.account!, chain: base })
    const fake = (await client.waitForTransactionReceipt({ hash })).contractAddress!
    await expect(detectPool(pub, v4, fake)).rejects.toThrow(/not created by the official Uniswap v3 factory/)
  })
})

describe('fork: v3 swaps through the original Universal Router', () => {
  it('exact input ETH → USDC wraps native, matches the quote and leaves nothing in the router', async () => {
    const r = await swap(v3, { zeroForOne: true, mode: 'exactIn', amount: parseEther('0.5'), payNative: true })
    expect(r.deltaIn).toBe(-parseEther('0.5'))
    expect(r.deltaOut).toBe(r.quote.amount)
    expect(r.events).toHaveLength(1)
    expect(r.events[0].amount0).toBe(-parseEther('0.5'))
    expect(r.events[0].amount1).toBe(r.deltaOut)
    expect(await routerHoldings()).toEqual({ eth: 0n, weth: 0n })
  })

  it('exact output USDC → ETH unwraps to native after Permit2 approvals', async () => {
    const want = parseEther('0.1')
    const r = await swap(v3, { zeroForOne: false, mode: 'exactOut', amount: want, receiveNative: true })
    expect(r.deltaOut).toBe(want)
    expect(-r.deltaIn).toBe(r.quote.amount)
    expect(-r.deltaIn).toBeLessThanOrEqual(r.limit)
    expect(await routerHoldings()).toEqual({ eth: 0n, weth: 0n })
  })

  it('exact output ETH → USDC returns unused wrapped native as ETH', async () => {
    const want = parseUnits('100', 6)
    const r = await swap(v3, { zeroForOne: true, mode: 'exactOut', amount: want, payNative: true })
    expect(r.deltaOut).toBe(want)
    expect(-r.deltaIn).toBe(r.quote.amount)
    expect(-r.deltaIn).toBeLessThan(r.limit)
    expect(await routerHoldings()).toEqual({ eth: 0n, weth: 0n })
  })
})

describe('fork: v2 swaps through the original Universal Router', () => {
  it('exact input WETH → USDC pays the wrapped token directly via Permit2 and matches the quote', async () => {
    await write({ address: WETH, abi: erc20, functionName: 'deposit', value: parseEther('1'), account: client.account, chain: base })
    const r = await swap(v2, { zeroForOne: true, mode: 'exactIn', amount: parseEther('0.3') })
    expect(r.deltaIn).toBe(-parseEther('0.3'))
    expect(r.deltaOut).toBe(r.quote.amount)
    expect(r.events[0].amount0).toBe(-parseEther('0.3'))
    expect(r.events[0].amount1).toBe(r.quote.amount)
  })

  it('exact output USDC → ETH unwraps to native', async () => {
    const want = parseEther('0.05')
    const r = await swap(v2, { zeroForOne: false, mode: 'exactOut', amount: want, receiveNative: true })
    // The router's V2 module recomputes the output from what actually reached the pair, and the input is
    // rounded up by getAmountIn, so exact output can deliver a hair more than requested, never less.
    expect(r.deltaOut).toBeGreaterThanOrEqual(want)
    expect(r.deltaOut - want).toBeLessThan(want / 1_000_000n)
    expect(-r.deltaIn).toBe(r.quote.amount)
    expect(await routerHoldings()).toEqual({ eth: 0n, weth: 0n })
  })
})
