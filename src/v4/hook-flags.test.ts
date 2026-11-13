import { describe, expect, it } from 'vitest'
import { zeroAddress } from 'viem'
import { hookPermissions } from './hook-flags'

describe('hookPermissions', () => {
  it('returns nothing for the zero address', () => {
    expect(hookPermissions(zeroAddress)).toEqual([])
  })

  it('reads beforeSwap and afterSwap from 0xC0', () => {
    expect(hookPermissions('0x00000000000000000000000000000000000000C0')).toEqual(['beforeSwap', 'afterSwap'])
  })

  it('reads the highest and lowest bits and ignores bits above 13', () => {
    expect(hookPermissions('0xfffffffffffffffffffffffffffffffffffff001')).toEqual([
      'beforeInitialize', 'afterInitialize', 'afterRemoveLiquidityReturnDelta',
    ])
  })
})
