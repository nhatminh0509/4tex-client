import type { Hex, PublicClient } from 'viem'
import { stateViewAbi } from './abi'
import type { V4Chain } from './chains'

export type PoolState = {
  sqrtPriceX96: bigint
  tick: number
  protocolFee: number
  lpFee: number
  liquidity: bigint
  blockNumber: bigint
}

export async function readPoolState(client: PublicClient, v4: V4Chain, poolId: Hex): Promise<PoolState> {
  // cacheTime 0: viem otherwise reuses a block number up to the polling interval old, which would read
  // the pool as it was before a swap that just landed.
  const blockNumber = await client.getBlockNumber({ cacheTime: 0 })
  const [[sqrtPriceX96, tick, protocolFee, lpFee], liquidity] = await Promise.all([
    client.readContract({ address: v4.stateView, abi: stateViewAbi, functionName: 'getSlot0', args: [poolId], blockNumber }),
    client.readContract({ address: v4.stateView, abi: stateViewAbi, functionName: 'getLiquidity', args: [poolId], blockNumber }),
  ])
  return { sqrtPriceX96, tick, protocolFee, lpFee, liquidity, blockNumber }
}

/** Price of currency0 in units of currency1, adjusted for decimals. Display only (float precision). */
export function priceFromSqrt(sqrtPriceX96: bigint, decimals0: number, decimals1: number): number {
  const ratio = Number(sqrtPriceX96) / 2 ** 96
  return ratio * ratio * 10 ** (decimals0 - decimals1)
}

/** Fee in hundredths of a bip (1e6 = 100%) as a percentage string. */
export const feePercent = (pips: number) => `${(pips / 10_000).toFixed(4).replace(/\.?0+$/, '')}%`
