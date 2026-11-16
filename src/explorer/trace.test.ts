import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  HttpRequestError, InternalRpcError, MethodNotFoundRpcError, MethodNotSupportedRpcError, encodeErrorResult, encodeFunctionData,
  encodeFunctionResult, getAddress, parseAbi, type Hex,
} from 'viem'
import { getV4Chain } from '../v4/chains'
import { universalRouterAbi } from '../v4/abi'
import { KNOWN_ERRORS_ABI } from '../v4/errors'
import type { ProxyClient } from './proxy'
import { clearTraceSupportCache, decodeTrace, fetchCallTrace, isUnsupportedTraceError, type CallFrame } from './trace'

const BASE = getV4Chain(8453)
const USER = getAddress('0x00000000000000000000000000000000000000aa')
const HOOK = getAddress('0x00000000000000000000000000000000000000c0')
const HASH: Hex = `0x${'12'.repeat(32)}`
const hookAbi = parseAbi(['function beforeSwap(address sender, bytes data) returns (bytes4)', 'error Blocked(address user)'])
const noProxy: ProxyClient = { getStorageAt: async () => undefined, readContract: async () => USER }

beforeEach(() => clearTraceSupportCache())

describe('fetchCallTrace', () => {
  it('returns the root frame', async () => {
    const root = { type: 'CALL', from: USER, to: HOOK, input: '0x' } as CallFrame
    expect(await fetchCallTrace({ request: async () => root }, HASH, '1|a')).toEqual({ status: 'ok', root })
  })

  it('classifies a missing method as unsupported and stops asking that RPC', async () => {
    const request = vi.fn(async () => { throw new MethodNotFoundRpcError(new Error('the method debug_traceTransaction does not exist/is not available')) })
    expect((await fetchCallTrace({ request }, HASH, '1|a')).status).toBe('unsupported')
    expect((await fetchCallTrace({ request }, HASH, '1|a')).status).toBe('unsupported')
    expect(request).toHaveBeenCalledTimes(1)
    // Another RPC is still asked.
    await fetchCallTrace({ request }, HASH, '1|b')
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('treats other failures as errors, not as missing support', async () => {
    const request = async () => { throw new InternalRpcError(new Error('execution timeout')) }
    expect(await fetchCallTrace({ request }, HASH, '1|a')).toMatchObject({ status: 'error' })
  })

  it('recognises the usual unsupported responses', () => {
    expect(isUnsupportedTraceError(new MethodNotSupportedRpcError(new Error('x')))).toBe(true)
    expect(isUnsupportedTraceError(new HttpRequestError({ url: 'https://rpc', status: 403 }))).toBe(true)
    expect(isUnsupportedTraceError(new Error('Unsupported method: debug_traceTransaction'))).toBe(true)
    expect(isUnsupportedTraceError(new HttpRequestError({ url: 'https://mainnet.base.org', status: 401, details: 'rejected due to request filter settings' }))).toBe(true)
    expect(isUnsupportedTraceError(new Error('header not found'))).toBe(false)
  })
})

describe('decodeTrace', () => {
  it('does not decode CREATE init code or a SELFDESTRUCT without input as calls', async () => {
    const root: CallFrame = {
      type: 'CALL', from: USER, to: HOOK, input: '0x',
      calls: [
        { type: 'CREATE', from: HOOK, to: USER, input: '0x3593564c00' },
        { type: 'SELFDESTRUCT', from: HOOK, to: USER } as unknown as CallFrame,
      ],
    }
    const lookup = vi.fn(async () => new Map())
    const { root: d } = await decodeTrace({ client: noProxy, sources: [], userAbi: () => undefined, lookup }, 8453, root)
    expect(d.calls.map((c) => [c.type, c.call, c.input])).toEqual([['CREATE', undefined, '0x3593564c00'], ['SELFDESTRUCT', undefined, '0x']])
    expect(lookup).not.toHaveBeenCalled()
  })

  it('decodes router → PoolManager → hook frames, outputs, and a hook revert with a pasted ABI', async () => {
    const execute = encodeFunctionData({ abi: universalRouterAbi, functionName: 'execute', args: ['0x10', ['0x'], 1n] })
    const unlock = encodeFunctionData({ abi: parseAbi(['function unlock(bytes data) returns (bytes)']), args: ['0x01'] })
    const before = encodeFunctionData({ abi: hookAbi, functionName: 'beforeSwap', args: [USER, '0x'] })
    const revertData = encodeErrorResult({ abi: hookAbi, errorName: 'Blocked', args: [USER] })
    const root: CallFrame = {
      type: 'CALL', from: USER, to: BASE.universalRouter, value: '0x5', gasUsed: '0x10', input: execute, error: 'execution reverted',
      output: encodeErrorResult({ abi: KNOWN_ERRORS_ABI, errorName: 'ExecutionFailed', args: [0n, revertData] }),
      calls: [{
        type: 'CALL', from: BASE.universalRouter, to: BASE.poolManager, input: unlock, error: 'execution reverted', output: revertData,
        calls: [
          { type: 'STATICCALL', from: BASE.poolManager, to: HOOK, input: before, output: encodeFunctionResult({ abi: hookAbi, functionName: 'beforeSwap', result: '0x575e24b4' }) },
          { type: 'CALL', from: BASE.poolManager, to: HOOK, input: '0xdeadbeef', error: 'execution reverted', output: revertData },
        ],
      }],
    }
    const lookup = vi.fn(async () => new Map([['0xdeadbeef' as Hex, ['poke()']]]))
    const { root: d } = await decodeTrace(
      { client: noProxy, sources: [], userAbi: (_c, a) => (a === HOOK ? hookAbi : undefined), lookup }, 8453, root,
    )
    expect(d.call).toMatchObject({ name: 'execute', source: 'built-in' })
    expect(d.value).toBe(5n)
    expect(d.revert?.map((f) => f.name)).toEqual(['ExecutionFailed', 'Blocked'])
    const pm = d.calls[0]
    expect(pm.call?.name).toBe('unlock')
    const [hookOk, hookBad] = pm.calls
    expect(hookOk).toMatchObject({ depth: 2, type: 'STATICCALL', call: { name: 'beforeSwap', source: 'user' } })
    expect(hookOk.outputParams?.[0].value).toBe('0x575e24b4')
    expect(hookBad.call).toBeUndefined() // poke() does not match 0xdeadbeef, so the guess is rejected.
    expect(hookBad.revert?.[0].name).toBe('Blocked')
    expect(lookup).toHaveBeenCalledWith({ selectors: ['0xdeadbeef'] }, expect.anything())
  })
})
