import { describe, expect, it } from 'vitest'
import { parseEther } from 'viem'
import { V2LiquidityError, v2AmountIn, v2AmountOut } from './quote'

describe('v2 quote math', () => {
  it('matches the Uniswap v2 reference vector for getAmountOut', () => {
    // 1 token in against 1000/1000 reserves.
    expect(v2AmountOut(parseEther('1'), parseEther('1000'), parseEther('1000'))).toBe(996006981039903216n)
  })

  it('getAmountIn is the smallest input that yields at least the output', () => {
    const rIn = parseEther('500'), rOut = 1_000_000_000_000n
    const out = 123_456_789n
    const need = v2AmountIn(out, rIn, rOut)
    expect(v2AmountOut(need, rIn, rOut)).toBeGreaterThanOrEqual(out)
    expect(v2AmountOut(need - 2n, rIn, rOut)).toBeLessThan(out)
  })

  it('rejects outputs at or above the reserve and empty pairs', () => {
    expect(() => v2AmountIn(10n, 100n, 10n)).toThrow(V2LiquidityError)
    expect(() => v2AmountOut(10n, 0n, 0n)).toThrow(V2LiquidityError)
  })
})
