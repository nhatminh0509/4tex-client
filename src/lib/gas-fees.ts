import type { FeeHistory } from 'viem'

/** The reward percentiles asked of `eth_feeHistory`, one per speed. */
export const FEE_PERCENTILES = [10, 50, 90] as const

/** The speeds the gas tracker offers, in the order of `FEE_PERCENTILES`. */
export const SPEEDS = ['Slow', 'Normal', 'Fast'] as const

/** Gas costs of common transactions, as starting points for the cost estimate. */
export const GAS_PRESETS: readonly { label: string; gas: number }[] = [
  { label: 'Transfer', gas: 21000 },
  { label: 'ERC-20 transfer', gas: 65000 },
  { label: 'Swap', gas: 180000 },
]

/** The fees of the next block, from recent blocks. */
export type FeeLevels = {
  /** The base fee of the latest block and the one the next block will charge. */
  baseFee: bigint
  nextBaseFee: bigint
  /** The priority fee to offer at each speed. */
  tips: readonly bigint[]
  /** The base fee of each recent block, oldest first, for the chart. */
  baseFees: readonly bigint[]
  /** The block the history ends at. */
  latestBlock: bigint
}

/** The median of some values; zero when there are none. */
function median(values: readonly bigint[]): bigint {
  if (values.length === 0) return 0n
  const sorted = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2n
}

/**
 * The fee levels from an `eth_feeHistory` answer asked with `FEE_PERCENTILES`. The tip for each speed is the median,
 * over the blocks, of what that percentile of each block paid; empty blocks (all zero) are left out so they do not
 * pull the tips down.
 */
export function feeLevels(history: FeeHistory): FeeLevels {
  const baseFees = history.baseFeePerGas
  const rewards = (history.reward ?? []).filter((block) => block.some((r) => r > 0n))
  return {
    baseFee: baseFees[baseFees.length - 2] ?? baseFees[0] ?? 0n,
    nextBaseFee: baseFees[baseFees.length - 1] ?? 0n,
    tips: FEE_PERCENTILES.map((_, i) => median(rewards.map((block) => block[i] ?? 0n))),
    baseFees: baseFees.slice(0, -1),
    latestBlock: history.oldestBlock + BigInt(Math.max(0, baseFees.length - 2)),
  }
}

/** What a transaction of `gasLimit` costs at a fee per gas, in wei. */
export const txCost = (gasLimit: bigint, feePerGas: bigint) => gasLimit * feePerGas
