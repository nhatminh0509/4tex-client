import { parseAbi, type Address, type PublicClient } from 'viem'

export const v3PoolAbi = parseAbi([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function fee() view returns (uint24)',
  'function tickSpacing() view returns (int24)',
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
  'function liquidity() view returns (uint128)',
  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick)',
])

export const v3FactoryAbi = parseAbi(['function getPool(address tokenA, address tokenB, uint24 fee) view returns (address pool)'])

export type V3State = { sqrtPriceX96: bigint; tick: number; liquidity: bigint; feeProtocol: number; blockNumber: bigint }

export async function readV3State(client: PublicClient, pool: Address): Promise<V3State> {
  // cacheTime 0: read the block a just-mined swap landed in, not a cached older one.
  const blockNumber = await client.getBlockNumber({ cacheTime: 0 })
  const [slot0, liquidity] = await Promise.all([
    client.readContract({ address: pool, abi: v3PoolAbi, functionName: 'slot0', blockNumber }),
    client.readContract({ address: pool, abi: v3PoolAbi, functionName: 'liquidity', blockNumber }),
  ])
  return { sqrtPriceX96: slot0[0], tick: slot0[1], liquidity, feeProtocol: slot0[5], blockNumber }
}
