import { describe, expect, it } from 'vitest'
import { feeLevels, txCost } from './gas-fees'

const GWEI = 10n ** 9n

describe('feeLevels', () => {
  // The shape of an eth_feeHistory answer for 3 blocks: one more base fee than blocks (the next block's).
  const history = {
    oldestBlock: 100n,
    baseFeePerGas: [10n * GWEI, 11n * GWEI, 12n * GWEI, 13n * GWEI],
    gasUsedRatio: [0.5, 0.9, 0.7],
    reward: [
      [1n * GWEI, 2n * GWEI, 5n * GWEI],
      [0n, 0n, 0n],
      [3n * GWEI, 4n * GWEI, 7n * GWEI],
    ],
  }

  it('takes the latest and next base fee, and the median tip of each speed over blocks that paid tips', () => {
    const levels = feeLevels(history)
    expect(levels.baseFee).toBe(12n * GWEI)
    expect(levels.nextBaseFee).toBe(13n * GWEI)
    expect(levels.tips).toEqual([2n * GWEI, 3n * GWEI, 6n * GWEI])
    expect(levels.baseFees).toEqual([10n * GWEI, 11n * GWEI, 12n * GWEI])
    expect(levels.latestBlock).toBe(102n)
  })

  it('gives zero tips when no block paid any', () => {
    expect(feeLevels({ ...history, reward: [[0n, 0n, 0n]] }).tips).toEqual([0n, 0n, 0n])
  })
})

describe('txCost', () => {
  it('multiplies the gas by the fee per gas', () => {
    expect(txCost(21000n, 15n * GWEI)).toBe(315000n * GWEI)
  })
})
