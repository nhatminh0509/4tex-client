import { describe, expect, it } from 'vitest'
import { encodeFunctionData, getAddress, type Abi, type Hex } from 'viem'
import { innerPayloads } from './inner-payloads'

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
const MULTI: Abi = [{
  type: 'function', name: 'multicall', stateMutability: 'nonpayable', outputs: [],
  inputs: [{ name: 'data', type: 'bytes[]' }],
}]

describe('innerPayloads', () => {
  it('reads the payloads of a batch of calls', () => {
    const input = encodeFunctionData({
      abi: BATCH, functionName: 'makeCalls',
      args: [[{ to: TO, value: 0n, data: APPROVE }, { to: TO, value: 0n, data: TRANSFER }]],
    })
    expect(innerPayloads(input, [BATCH])).toEqual([APPROVE, TRANSFER])
  })

  it('reads the elements of a bytes array', () => {
    const input = encodeFunctionData({ abi: MULTI, functionName: 'multicall', args: [[APPROVE, TRANSFER]] })
    expect(innerPayloads(input, [MULTI])).toEqual([APPROVE, TRANSFER])
  })

  it('skips ABIs that do not decode the input, and empty payloads', () => {
    const input = encodeFunctionData({ abi: MULTI, functionName: 'multicall', args: [['0x']] })
    expect(innerPayloads(input, [undefined, BATCH])).toEqual([])
    expect(innerPayloads(input, [MULTI])).toEqual([])
    expect(innerPayloads('0x', [MULTI])).toEqual([])
  })
})
