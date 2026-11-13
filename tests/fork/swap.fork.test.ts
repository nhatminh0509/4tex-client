import { beforeAll, describe, expect, it } from 'vitest'
import { parseEther, parseUnits, zeroAddress, type Hex, type PublicClient } from 'viem'
import { base } from 'viem/chains'
import { setupFork, testHookAbi, HOOK_ADDRESS } from './setup-fork'
import { poolKeyFromId, type PoolKey } from '../../src/v4/pool-key'
import { quoteSingle } from '../../src/v4/quote'
import { pendingApprovals } from '../../src/v4/approvals'
import { applySlippage, swapCurrencies, type SwapMode } from '../../src/v4/router'
import { deadlineIn, simulateSwap } from '../../src/v4/execute'
import { decodeRevert, revertDataOf } from '../../src/v4/errors'
import { swapEventsFor, userDelta } from '../../src/v4/result'
import { readPoolState } from '../../src/v4/state-view'

const RPC = process.env.FORK_ANVIL_URL
if (!RPC) throw new Error('FORK_ANVIL_URL is not set; run `npm run test:fork`')

let env: Awaited<ReturnType<typeof setupFork>>
let pub: PublicClient

beforeAll(async () => {
  env = await setupFork(RPC)
  pub = env.client as unknown as PublicClient
})

async function swap(key: PoolKey, zeroForOne: boolean, mode: SwapMode, amount: bigint, hookData: Hex = '0x') {
  const { client, account, v4 } = env
  const { currencyIn, currencyOut } = swapCurrencies(key, zeroForOne)
  const quote = await quoteSingle(pub, v4, { poolKey: key, zeroForOne, mode, amount, hookData })
  const limit = applySlippage(quote.amount, mode, 50)
  const maxIn = mode === 'exactIn' ? amount : limit

  const steps = await pendingApprovals(pub, v4, currencyIn, account.address, maxIn, 'token')
  for (const step of steps) {
    const hash = await client.writeContract({ ...step.request, account, chain: base } as Parameters<typeof client.writeContract>[0])
    await client.waitForTransactionReceipt({ hash })
  }
  expect(await pendingApprovals(pub, v4, currencyIn, account.address, maxIn, 'token')).toEqual([])

  const req = { poolKey: key, zeroForOne, mode, amount, limit, hookData, recipient: account.address }
  const call = await simulateSwap(pub, v4, req, deadlineIn(20), account.address)
  const hash = await client.writeContract({ ...call, account, chain: base })
  const receipt = await client.waitForTransactionReceipt({ hash })
  expect(receipt.status).toBe('success')
  return {
    receipt, quote, limit, steps,
    deltaIn: (await userDelta(pub, receipt, currencyIn, account.address))!,
    deltaOut: (await userDelta(pub, receipt, currencyOut, account.address))!,
  }
}

describe('fork: Uniswap v4 single-pool swaps through the original Universal Router', () => {
  it('resolves both pools from PoolId through the Initialize-log fallback, hash re-verified', async () => {
    for (const [id, key] of [[env.ethPoolId, env.ethPool], [env.tokenPoolId, env.tokenPool]] as const) {
      const found = await poolKeyFromId(pub, env.v4, id)
      expect(found.source).toBe('initialize-log')
      expect(found.key).toEqual(key)
    }
  })

  it('exact input ETH → TKA with hookData succeeds and decodes the Swap event', async () => {
    const before = await readPoolState(pub, env.v4, env.ethPoolId)
    const r = await swap(env.ethPool, true, 'exactIn', parseEther('1'), '0x1234')
    const swaps = swapEventsFor(r.receipt, env.v4.poolManager, env.ethPoolId)
    expect(swaps).toHaveLength(1)
    expect(swaps[0].amount0).toBe(-parseEther('1'))
    expect(swaps[0].amount1).toBeGreaterThanOrEqual(r.limit)
    expect(r.deltaOut).toBe(swaps[0].amount1)
    expect(r.deltaOut).toBeGreaterThanOrEqual(r.limit)
    expect(r.deltaIn).toBe(-parseEther('1'))
    const after = await readPoolState(pub, env.v4, env.ethPoolId)
    expect(after.tick).toBe(swaps[0].tick)
    expect(after.tick).toBeLessThan(before.tick)
    // The hook saw the Universal Router as sender and received the hookData.
    const hookLogs = r.receipt.logs.filter((l) => l.address.toLowerCase() === HOOK_ADDRESS.toLowerCase())
    expect(hookLogs).toHaveLength(1)
  })

  it('exact output ETH → TKA sweeps leftover ETH back to the user', async () => {
    const want = parseUnits('0.5', 18)
    const r = await swap(env.ethPool, true, 'exactOut', want)
    expect(r.deltaOut).toBe(want)
    expect(-r.deltaIn).toBeLessThanOrEqual(r.limit)
    expect(-r.deltaIn).toBe(r.quote.amount)
    expect(await pub.getBalance({ address: env.v4.universalRouter })).toBe(0n)
  })

  it('exact input TKA → TKB through the full Permit2 approval sequence', async () => {
    const zeroForOne = env.tokenPool.currency0 === env.tA
    const r = await swap(env.tokenPool, zeroForOne, 'exactIn', parseEther('10'))
    expect(r.steps.map((s) => s.kind)).toEqual(['erc20-to-permit2', 'permit2-to-router'])
    expect(r.deltaIn).toBe(-parseEther('10'))
    expect(r.deltaOut).toBeGreaterThanOrEqual(r.limit)
  })

  it('exact output TKB → TKA', async () => {
    const zeroForOne = env.tokenPool.currency0 === env.tB
    const want = parseEther('5')
    const r = await swap(env.tokenPool, zeroForOne, 'exactOut', want)
    expect(r.deltaOut).toBe(want)
    expect(-r.deltaIn).toBeLessThanOrEqual(r.limit)
  })

  it('a hook revert is decoded to the hook custom error through WrappedError', async () => {
    const { v4, account } = env
    const key = env.ethPool
    const amount = parseEther('0.1')
    const req = { poolKey: key, zeroForOne: true, mode: 'exactIn' as const, amount, limit: 0n, hookData: '0xdead' as Hex, recipient: account.address }
    let err: unknown
    try {
      await simulateSwap(pub, v4, req, deadlineIn(20), account.address)
    } catch (e) {
      err = e
    }
    expect(err).toBeDefined()
    const data = revertDataOf(err)
    expect(data).toBeDefined()
    const frames = decodeRevert(data!, [testHookAbi()])
    const last = frames[frames.length - 1]
    expect(last.name).toBe('Blocked')
    expect(last.target?.toLowerCase()).toBe(HOOK_ADDRESS.toLowerCase())
    expect(frames.some((f) => f.name === 'WrappedError')).toBe(true)
    expect(key.currency0).toBe(zeroAddress)

    // The Quoter wraps the same hook revert in UnexpectedRevertBytes; it must decode to the same error.
    let quoteErr: unknown
    try {
      await quoteSingle(pub, v4, { poolKey: key, zeroForOne: true, mode: 'exactIn', amount, hookData: '0xdead' })
    } catch (e) {
      quoteErr = e
    }
    const quoteFrames = decodeRevert(revertDataOf(quoteErr)!, [testHookAbi()])
    expect(quoteFrames[0].name).toBe('UnexpectedRevertBytes')
    expect(quoteFrames[quoteFrames.length - 1].name).toBe('Blocked')
  })
})
