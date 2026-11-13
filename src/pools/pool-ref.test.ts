import { describe, expect, it } from 'vitest'
import { zeroAddress } from 'viem'
import { classifyPoolInput, poolFeeLabel, type PoolRef } from './pool-ref'

const token = { address: zeroAddress, symbol: 'ETH', decimals: 18 } as const

describe('classifyPoolInput', () => {
  it('treats 32 bytes as a v4 PoolId and 20 bytes as a pool address', () => {
    expect(classifyPoolInput(' 0x96d4b53a38337a5733179751781178a2613306063c511b78cd02684739288c0a ')).toBe('v4-pool-id')
    expect(classifyPoolInput('0xd0b53D9277642d899DF5C87A3966A349A798F224')).toBe('pool-address')
  })

  it('rejects other lengths and non-hex', () => {
    expect(classifyPoolInput('0x1234')).toBe('invalid')
    expect(classifyPoolInput('d0b53D9277642d899DF5C87A3966A349A798F224')).toBe('invalid')
    expect(classifyPoolInput('0xZZb53D9277642d899DF5C87A3966A349A798F224')).toBe('invalid')
  })
})

describe('poolFeeLabel', () => {
  const base = { chainId: 8453, token0: token, token1: token, source: 'test' }
  it('labels v2 as 0.3%, v3 by its fee and dynamic v4 as dynamic', () => {
    expect(poolFeeLabel({ ...base, version: 'v2', id: zeroAddress } as PoolRef)).toBe('0.3%')
    expect(poolFeeLabel({ ...base, version: 'v3', id: zeroAddress, fee: 500, tickSpacing: 10 } as PoolRef)).toBe('0.05%')
    expect(poolFeeLabel({ ...base, version: 'v4', id: '0x00', key: { currency0: zeroAddress, currency1: zeroAddress, fee: 0x800000, tickSpacing: 1, hooks: zeroAddress } } as PoolRef)).toBe('Dynamic fee')
  })
})
