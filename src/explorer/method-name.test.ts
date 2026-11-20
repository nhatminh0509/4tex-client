import { describe, expect, it } from 'vitest'
import { toFunctionSelector, type Abi, type AbiFunction } from 'viem'
import { functionNameBySelector } from './method-name'

const OWN: Abi = [
  { type: 'function', name: 'sweepAll', inputs: [], outputs: [], stateMutability: 'nonpayable' },
]
const COMMON: Abi = [
  { type: 'function', name: 'transfer', inputs: [{ name: 'to', type: 'address' }, { name: 'value', type: 'uint256' }], outputs: [{ type: 'bool' }], stateMutability: 'nonpayable' },
]

describe('functionNameBySelector', () => {
  it('finds a function by its selector in the given ABI', () => {
    expect(functionNameBySelector([OWN], toFunctionSelector(OWN[0] as AbiFunction))).toBe('sweepAll')
    expect(functionNameBySelector([COMMON], '0xa9059cbb')).toBe('transfer')
  })

  it('tries the ABIs in order and skips missing ones', () => {
    expect(functionNameBySelector([undefined, COMMON], '0xA9059CBB')).toBe('transfer')
    expect(functionNameBySelector([], '0xa9059cbb')).toBeUndefined()
  })
})
