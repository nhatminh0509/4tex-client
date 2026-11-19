import { describe, expect, it } from 'vitest'
import { MAX_TICK, MIN_TICK, amountsForLiquidity, decodePositionInfo, feesEarned, inRange, priceAtTick, sqrtRatioAtTick, type LpPosition } from './lp-position'

const Q96 = 2n ** 96n

describe('sqrtRatioAtTick', () => {
  it('matches TickMath at tick 0 and at both ends of the range', () => {
    expect(sqrtRatioAtTick(0)).toBe(Q96)
    expect(sqrtRatioAtTick(MIN_TICK)).toBe(4295128739n)
    expect(sqrtRatioAtTick(MAX_TICK)).toBe(1461446703485210103287273052203988822378723970342n)
  })

  it('follows sqrt(1.0001^tick) and rises with the tick', () => {
    for (const tick of [-201730, -60, 1, 60, 200730]) {
      const expected = Math.sqrt(1.0001 ** tick) * 2 ** 96
      expect(Number(sqrtRatioAtTick(tick)) / expected).toBeCloseTo(1, 9)
    }
    expect(sqrtRatioAtTick(-1)).toBeLessThan(sqrtRatioAtTick(0))
    expect(sqrtRatioAtTick(1)).toBeGreaterThan(sqrtRatioAtTick(0))
  })

  it('rejects a tick outside the range', () => {
    expect(() => sqrtRatioAtTick(MAX_TICK + 1)).toThrow(/out of range/)
  })
})

describe('amountsForLiquidity', () => {
  const L = 10n ** 18n
  it('holds only token0 below the range and only token1 above it', () => {
    expect(amountsForLiquidity(sqrtRatioAtTick(-120), -60, 60, L)).toMatchObject({ amount1: 0n })
    expect(amountsForLiquidity(sqrtRatioAtTick(-120), -60, 60, L).amount0).toBeGreaterThan(0n)
    expect(amountsForLiquidity(sqrtRatioAtTick(120), -60, 60, L)).toMatchObject({ amount0: 0n })
    expect(amountsForLiquidity(sqrtRatioAtTick(120), -60, 60, L).amount1).toBeGreaterThan(0n)
  })

  it('holds both tokens in equal parts at the middle of a symmetric range at price 1', () => {
    const { amount0, amount1 } = amountsForLiquidity(Q96, -60, 60, L)
    // L * (1 - 1/sqrt(1.0001^60)) for each side.
    const expected = 1e18 * (1 - 1 / Math.sqrt(1.0001 ** 60))
    expect(Number(amount0) / expected).toBeCloseTo(1, 6)
    expect(Number(amount1) / expected).toBeCloseTo(1, 6)
  })
})

describe('feesEarned', () => {
  it('multiplies the fee growth since the checkpoint by the liquidity, in Q128', () => {
    expect(feesEarned(3n * 2n ** 128n, 2n ** 128n, 7n)).toBe(14n)
  })

  it('wraps around 2^256 like the contracts', () => {
    expect(feesEarned(5n * 2n ** 128n, 2n ** 256n - 5n * 2n ** 128n, 1n)).toBe(10n)
  })
})

describe('decodePositionInfo', () => {
  it('reads negative ticks and the subscriber flag from a v4 PositionInfo', () => {
    const u24 = (t: number) => BigInt(t < 0 ? t + 2 ** 24 : t)
    const info = (0xabcdefn << 56n) | (u24(-200730) << 32n) | (u24(-201730) << 8n) | 1n
    expect(decodePositionInfo(info)).toEqual({ tickLower: -201730, tickUpper: -200730, hasSubscriber: true })
    expect(decodePositionInfo((u24(60) << 32n) | (u24(-60) << 8n))).toEqual({ tickLower: -60, tickUpper: 60, hasSubscriber: false })
  })
})

describe('priceAtTick / inRange', () => {
  it('turns a tick into a price adjusted for decimals', () => {
    // WETH (token0, 18 decimals) in USDC (token1, 6 decimals) at tick -201730: about 1736 USDC per WETH.
    expect(priceAtTick(-201730, 18, 6)).toBeGreaterThan(1700)
    expect(priceAtTick(-201730, 18, 6)).toBeLessThan(1780)
  })

  it('counts the lower tick in the range and the upper tick out of it', () => {
    const p = { tickLower: -60, tickUpper: 60 } as LpPosition
    expect(inRange({ ...p, tick: -60 })).toBe(true)
    expect(inRange({ ...p, tick: 60 })).toBe(false)
    expect(inRange({ ...p, tick: undefined })).toBe(false)
  })
})
