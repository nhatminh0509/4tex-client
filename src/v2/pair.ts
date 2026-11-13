import { parseAbi, type Address, type PublicClient } from 'viem'

export const v2PairAbi = parseAbi([
  'function token0() view returns (address)',
  'function token1() view returns (address)',
  'function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)',
  'event Swap(address indexed sender, uint256 amount0In, uint256 amount1In, uint256 amount0Out, uint256 amount1Out, address indexed to)',
])

export const v2FactoryAbi = parseAbi(['function getPair(address tokenA, address tokenB) view returns (address pair)'])

/** Uniswap v2 charges 0.3% on every pair, expressed in v4-style pips. */
export const V2_FEE_PIPS = 3000

export type V2State = { reserve0: bigint; reserve1: bigint; blockNumber: bigint }

export async function readV2State(client: PublicClient, pair: Address): Promise<V2State> {
  const blockNumber = await client.getBlockNumber({ cacheTime: 0 })
  const [reserve0, reserve1] = await client.readContract({ address: pair, abi: v2PairAbi, functionName: 'getReserves', blockNumber })
  return { reserve0, reserve1, blockNumber }
}
