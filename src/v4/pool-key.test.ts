import { describe, expect, it } from 'vitest'
import { slice, zeroAddress } from 'viem'
import { DYNAMIC_FEE_FLAG, poolIdOf, validatePoolKey, type PoolKey } from './pool-key'

// Base ETH/USDC 0.05% pool. Confirmed on 2026-11-13: PositionManager.poolKeys(slice(id, 0, 25)) on Base
// returns exactly this key, and StateView.getSlot0(id) is initialized.
const BASE_ETH_USDC: PoolKey = {
  currency0: zeroAddress,
  currency1: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  fee: 500,
  tickSpacing: 10,
  hooks: zeroAddress,
}
const BASE_ETH_USDC_ID = '0x96d4b53a38337a5733179751781178a2613306063c511b78cd02684739288c0a'

describe('poolIdOf', () => {
  it('matches the on-chain PoolId of a known pool', () => {
    expect(poolIdOf(BASE_ETH_USDC)).toBe(BASE_ETH_USDC_ID)
  })

  it('changes when any field changes', () => {
    expect(poolIdOf({ ...BASE_ETH_USDC, fee: 3000 })).not.toBe(BASE_ETH_USDC_ID)
    expect(poolIdOf({ ...BASE_ETH_USDC, hooks: '0x00000000000000000000000000000000000000c0' })).not.toBe(BASE_ETH_USDC_ID)
  })

  it('PositionManager key is the first 25 bytes of the PoolId', () => {
    const short = slice(BASE_ETH_USDC_ID, 0, 25)
    expect(short).toHaveLength(2 + 50)
    expect(BASE_ETH_USDC_ID.startsWith(short)).toBe(true)
  })
})

describe('validatePoolKey', () => {
  it('accepts a valid key, including a dynamic fee', () => {
    expect(validatePoolKey(BASE_ETH_USDC)).toEqual([])
    expect(validatePoolKey({ ...BASE_ETH_USDC, fee: DYNAMIC_FEE_FLAG })).toEqual([])
  })

  it('rejects unsorted currencies, bad fee, bad tick spacing and bad addresses', () => {
    expect(validatePoolKey({ ...BASE_ETH_USDC, currency0: BASE_ETH_USDC.currency1, currency1: zeroAddress })).toEqual([
      'currency0 must be numerically lower than currency1',
    ])
    expect(validatePoolKey({ ...BASE_ETH_USDC, fee: 1_000_001 })[0]).toMatch(/fee/)
    expect(validatePoolKey({ ...BASE_ETH_USDC, tickSpacing: 0 })[0]).toMatch(/tickSpacing/)
    expect(validatePoolKey({ ...BASE_ETH_USDC, hooks: '0x123' as never })[0]).toMatch(/hooks/)
  })
})
