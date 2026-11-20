import { describe, expect, it } from 'vitest'
import { encodeFunctionData, getAddress, toFunctionSelector, type Abi, type Hex } from 'viem'
import { buildCallTrees, isSettled, MAX_TIERS, type CallNode } from './call-tree'
import type { SignatureMap } from './signatures'

const TO = getAddress('0x0000000000000000000000000000000000000abc')
const APPROVE = `0x095ea7b3${'0'.repeat(127)}1` as Hex
const TRANSFER = `0xa9059cbb${'0'.repeat(127)}2` as Hex

const BATCH: Abi = [{
  type: 'function', name: 'makeCalls', stateMutability: 'payable', outputs: [],
  inputs: [{
    name: 'calls', type: 'tuple[]',
    components: [{ name: 'to', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'data', type: 'bytes' }],
  }],
}]
const MULTICALL_SIG = 'multicall(bytes[])'
const MULTICALL_DATA = encodeFunctionData({
  abi: [{ type: 'function', name: 'multicall', stateMutability: 'nonpayable', outputs: [], inputs: [{ name: 'data', type: 'bytes[]' }] }],
  functionName: 'multicall', args: [[APPROVE]],
})

const input = encodeFunctionData({
  abi: BATCH, functionName: 'makeCalls',
  args: [[{ to: TO, value: 0n, data: TRANSFER }, { to: TO, value: 0n, data: MULTICALL_DATA }]],
})

describe('buildCallTrees', () => {
  it('names each tier, looking up only the selectors no ABI knows', async () => {
    const asked: Hex[][] = []
    const lookup = async (selectors: Hex[]): Promise<SignatureMap> => {
      asked.push(selectors)
      const multicall = toFunctionSelector(MULTICALL_SIG).toLowerCase() as Hex
      return new Map(selectors.includes(multicall) ? [[multicall, [MULTICALL_SIG]]] : [])
    }
    const [root] = await buildCallTrees([{ input, target: BATCH }], lookup)
    expect(root?.name).toBe('makeCalls')
    expect(root?.children.map((c) => c.name)).toEqual(['transfer', 'multicall'])
    expect(root?.children[1]?.children.map((c) => c.name)).toEqual(['approve'])
    // "makeCalls" and "transfer" are known from ABIs, so only the multicall selector went to the lookup.
    expect(asked.flat()).toEqual([toFunctionSelector(MULTICALL_SIG).toLowerCase()])
  })

  it('stops after the tiers it reads when nothing answers', async () => {
    let calls = 0
    const lookup = async (): Promise<SignatureMap> => {
      calls++
      return new Map()
    }
    const [root] = await buildCallTrees([{ input, target: BATCH }], lookup)
    expect(root?.name).toBe('makeCalls')
    expect(root?.children[1]?.name).toBeUndefined()
    expect(calls).toBeLessThanOrEqual(MAX_TIERS)
  })
})

describe('isSettled', () => {
  const answered = (s: string) => s === '0x00000002'

  it('is true when every call is named or answered for', () => {
    const named: CallNode = { selector: '0x00000001', name: 'a', children: [] }
    const unanswered: CallNode = { selector: '0x00000009', children: [] }
    const answeredNoName: CallNode = { selector: '0x00000002', children: [] }
    expect(isSettled({ selector: '0x00000003', name: 'b', children: [named, answeredNoName] }, answered)).toBe(true)
    expect(isSettled({ selector: '0x00000003', name: 'b', children: [named, unanswered] }, answered)).toBe(false)
  })
})
