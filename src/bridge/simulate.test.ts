import { describe, expect, it } from 'vitest'
import { BaseError, encodeErrorResult, parseAbi, type Address } from 'viem'
import { simulateTransaction, type SimClient } from './simulate'

const FROM = '0x00000000000000000000000000000000000000aa' as Address
const TO = '0x00000000000000000000000000000000000000bb'

/** A client stand-in that records the call it was given. */
function client(call: SimClient['call'], estimateGas: SimClient['estimateGas'] = async () => 21000n) {
  const calls: unknown[] = []
  const c = {
    call: (async (args: unknown) => { calls.push(args); return call(args as never) }) as SimClient['call'],
    estimateGas,
  }
  return { c, calls }
}

const reverted = (data: string) => Object.assign(new BaseError('Execution reverted'), { data })

describe('simulateTransaction', () => {
  it('calls from the impersonated address with the dapp fields, and reports success with the gas estimate', async () => {
    const { c, calls } = client(async () => ({ data: '0x01' }))
    const outcome = await simulateTransaction(c, FROM, { from: FROM, to: TO, data: '0xa9059cbb', value: '0xde0b6b3a7640000', gas: '0x5208' })
    expect(outcome).toEqual({ status: 'success', returnData: '0x01', gas: 21000n })
    expect(calls).toEqual([{ account: FROM, to: TO, data: '0xa9059cbb', value: 10n ** 18n, gas: 21000n }])
  })

  it('still reports success when the gas cannot be estimated, and no return data as 0x', async () => {
    const { c } = client(async () => ({ data: undefined }), async () => { throw new Error('no estimate') })
    expect(await simulateTransaction(c, FROM, { to: TO })).toEqual({ status: 'success', returnData: '0x', gas: undefined })
  })

  it('leaves out malformed fields instead of guessing them', async () => {
    const { c, calls } = client(async () => ({ data: '0x' }))
    await simulateTransaction(c, FROM, { to: 'not an address', data: 'zz', value: 'lots' })
    expect(calls).toEqual([{ account: FROM, to: undefined, data: undefined, value: undefined, gas: undefined }])
  })

  it('decodes the revert reason', async () => {
    const data = encodeErrorResult({ abi: parseAbi(['error Error(string)']), errorName: 'Error', args: ['STF'] })
    const { c } = client(async () => { throw reverted(data) })
    expect(await simulateTransaction(c, FROM, { to: TO })).toEqual({ status: 'reverted', reason: 'Error(STF)', data })
  })

  it('reports a failure without revert data as failed, with its message', async () => {
    const { c } = client(async () => { throw new Error('fetch failed\nat somewhere') })
    expect(await simulateTransaction(c, FROM, { to: TO })).toEqual({ status: 'failed', reason: 'fetch failed' })
  })
})
