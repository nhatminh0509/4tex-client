import { getAddress, isAddressEqual, maxUint128, numberToHex, parseAbi, type Address, type Hex, type PublicClient } from 'viem'
import { stateViewAbi } from '../v4/abi'
import type { V4Chain } from '../v4/chains'
import { poolIdOf, type PoolKey } from '../v4/pool-key'
import { fetchTokenInfo, type TokenInfo } from '../v4/tokens'

// A liquidity position NFT (Uniswap v4 PositionManager, Uniswap v3 NonfungiblePositionManager or a fork that keeps
// its interface): the pool, the price range, the liquidity, what it holds now and the fees it can collect. Read with
// view calls and one simulated `collect` (v3) only: no event logs are scanned.

const Q96 = 2n ** 96n
const Q128 = 2n ** 128n
const MAX_UINT256 = 2n ** 256n - 1n
export const MIN_TICK = -887272
export const MAX_TICK = 887272

const v4PositionManagerAbi = parseAbi([
  'function getPoolAndPositionInfo(uint256 tokenId) view returns ((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, uint256 info)',
  'function getPositionLiquidity(uint256 tokenId) view returns (uint128 liquidity)',
])

const v4StateViewAbi = parseAbi([
  'function getPositionInfo(bytes32 poolId, address owner, int24 tickLower, int24 tickUpper, bytes32 salt) view returns (uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128)',
  'function getFeeGrowthInside(bytes32 poolId, int24 tickLower, int24 tickUpper) view returns (uint256 feeGrowthInside0X128, uint256 feeGrowthInside1X128)',
])

const v3PositionManagerAbi = parseAbi([
  'function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)',
  'function factory() view returns (address)',
  'struct CollectParams { uint256 tokenId; address recipient; uint128 amount0Max; uint128 amount1Max; }',
  'function collect(CollectParams params) payable returns (uint256 amount0, uint256 amount1)',
])

const v3FactoryAbi = parseAbi(['function getPool(address tokenA, address tokenB, uint24 fee) view returns (address pool)'])
const v3PoolSlot0Abi = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint8 feeProtocol, bool unlocked)',
])

/** Uniswap's TickMath.getSqrtRatioAtTick: the Q64.96 square root price at a tick, exactly as the contracts compute it. */
export function sqrtRatioAtTick(tick: number): bigint {
  if (!Number.isInteger(tick) || tick < MIN_TICK || tick > MAX_TICK) throw new Error(`Tick out of range: ${tick}`)
  const abs = BigInt(Math.abs(tick))
  let ratio = abs & 0x1n ? 0xfffcb933bd6fad37aa2d162d1a594001n : 0x100000000000000000000000000000000n
  const steps: [bigint, bigint][] = [
    [0x2n, 0xfff97272373d413259a46990580e213an], [0x4n, 0xfff2e50f5f656932ef12357cf3c7fdccn],
    [0x8n, 0xffe5caca7e10e4e61c3624eaa0941cd0n], [0x10n, 0xffcb9843d60f6159c9db58835c926644n],
    [0x20n, 0xff973b41fa98c081472e6896dfb254c0n], [0x40n, 0xff2ea16466c96a3843ec78b326b52861n],
    [0x80n, 0xfe5dee046a99a2a811c461f1969c3053n], [0x100n, 0xfcbe86c7900a88aedcffc83b479aa3a4n],
    [0x200n, 0xf987a7253ac413176f2b074cf7815e54n], [0x400n, 0xf3392b0822b70005940c7a398e4b70f3n],
    [0x800n, 0xe7159475a2c29b7443b29c7fa6e889d9n], [0x1000n, 0xd097f3bdfd2022b8845ad8f792aa5825n],
    [0x2000n, 0xa9f746462d870fdf8a65dc1f90e061e5n], [0x4000n, 0x70d869a156d2a1b890bb3df62baf32f7n],
    [0x8000n, 0x31be135f97d08fd981231505542fcfa6n], [0x10000n, 0x9aa508b5b7a84e1c677de54f3e99bc9n],
    [0x20000n, 0x5d6af8dedb81196699c329225ee604n], [0x40000n, 0x2216e584f5fa1ea926041bedfe98n],
    [0x80000n, 0x48a170391f7dc42444e8fa2n],
  ]
  for (const [bit, factor] of steps) if (abs & bit) ratio = (ratio * factor) >> 128n
  if (tick > 0) ratio = MAX_UINT256 / ratio
  return (ratio >> 32n) + (ratio % (1n << 32n) === 0n ? 0n : 1n)
}

/**
 * The token amounts a liquidity holds at a price (rounded down, as when it is withdrawn): only token0 below the
 * range, only token1 above it, both inside it.
 */
export function amountsForLiquidity(sqrtPriceX96: bigint, tickLower: number, tickUpper: number, liquidity: bigint): { amount0: bigint; amount1: bigint } {
  const a = sqrtRatioAtTick(tickLower)
  const b = sqrtRatioAtTick(tickUpper)
  const amount0 = (from: bigint) => ((liquidity << 96n) * (b - from)) / b / from
  const amount1 = (to: bigint) => (liquidity * (to - a)) / Q96
  if (sqrtPriceX96 <= a) return { amount0: amount0(a), amount1: 0n }
  if (sqrtPriceX96 >= b) return { amount0: 0n, amount1: amount1(b) }
  return { amount0: amount0(sqrtPriceX96), amount1: amount1(sqrtPriceX96) }
}

/** Fees earned since the last checkpoint: fee growth inside the range wraps around 2^256, as in the contracts. */
export const feesEarned = (growthNow: bigint, growthLast: bigint, liquidity: bigint) =>
  (((growthNow - growthLast) & MAX_UINT256) * liquidity) / Q128

const signed24 = (v: bigint) => Number(v >= 1n << 23n ? v - (1n << 24n) : v)

/**
 * The ticks packed in a v4 PositionInfo: from the top, 200 bits of the PoolId, then tickUpper (24 bits), tickLower
 * (24 bits) and hasSubscriber (8 bits).
 */
export function decodePositionInfo(info: bigint): { tickLower: number; tickUpper: number; hasSubscriber: boolean } {
  return {
    hasSubscriber: (info & 0xffn) !== 0n,
    tickLower: signed24((info >> 8n) & 0xffffffn),
    tickUpper: signed24((info >> 32n) & 0xffffffn),
  }
}

/** The price of token0 in token1 at a tick, adjusted for decimals. Display only (float precision). */
export const priceAtTick = (tick: number, decimals0: number, decimals1: number) => 1.0001 ** tick * 10 ** (decimals0 - decimals1)

export type LpPosition = {
  protocol: 'Uniswap v4' | 'Uniswap v3' | 'Uniswap v3 compatible'
  token0: TokenInfo
  token1: TokenInfo
  /** Fee in hundredths of a bip; for v4 it may carry the dynamic-fee flag. */
  fee: number
  tickLower: number
  tickUpper: number
  liquidity: bigint
  /** v4: the PoolId and key; v3: the pool's address. */
  poolId?: Hex
  poolKey?: PoolKey
  pool?: Address
  /** The pool's price now, when it could be read. */
  sqrtPriceX96?: bigint
  tick?: number
  /** What the liquidity holds at the current price. */
  amount0?: bigint
  amount1?: bigint
  /** Fees the owner can collect now. */
  fees0?: bigint
  fees1?: bigint
}

/** Whether the pool's current tick is inside the position's range (the range is [tickLower, tickUpper)). */
export const inRange = (p: LpPosition) => p.tick !== undefined && p.tick >= p.tickLower && p.tick < p.tickUpper

async function readV4(client: PublicClient, v4: V4Chain, tokenId: bigint): Promise<LpPosition> {
  const [[poolKey, info], liquidity] = await Promise.all([
    client.readContract({ address: v4.positionManager, abi: v4PositionManagerAbi, functionName: 'getPoolAndPositionInfo', args: [tokenId] }),
    client.readContract({ address: v4.positionManager, abi: v4PositionManagerAbi, functionName: 'getPositionLiquidity', args: [tokenId] }),
  ])
  if (poolKey.tickSpacing === 0) throw new Error('This token has no position (it was burned or never minted).')
  const key: PoolKey = { ...poolKey }
  const poolId = poolIdOf(key)
  const { tickLower, tickUpper } = decodePositionInfo(info)
  // The PositionManager owns every position in the PoolManager, told apart by the token id as salt.
  const salt = numberToHex(tokenId, { size: 32 })
  const [token0, token1, [sqrtPriceX96, tick], [, last0, last1], [now0, now1]] = await Promise.all([
    fetchTokenInfo(client, v4.chain, key.currency0),
    fetchTokenInfo(client, v4.chain, key.currency1),
    client.readContract({ address: v4.stateView, abi: stateViewAbi, functionName: 'getSlot0', args: [poolId] }),
    client.readContract({ address: v4.stateView, abi: v4StateViewAbi, functionName: 'getPositionInfo', args: [poolId, v4.positionManager, tickLower, tickUpper, salt] }),
    client.readContract({ address: v4.stateView, abi: v4StateViewAbi, functionName: 'getFeeGrowthInside', args: [poolId, tickLower, tickUpper] }),
  ])
  return {
    protocol: 'Uniswap v4', token0, token1, fee: key.fee, tickLower, tickUpper, liquidity, poolId, poolKey: key,
    sqrtPriceX96, tick, ...amountsForLiquidity(sqrtPriceX96, tickLower, tickUpper, liquidity),
    fees0: feesEarned(now0, last0, liquidity), fees1: feesEarned(now1, last1, liquidity),
  }
}

async function readV3(client: PublicClient, v4: V4Chain, contract: Address, tokenId: bigint, owner?: Address): Promise<LpPosition | undefined> {
  const [positions, factory] = await client.multicall({
    allowFailure: true,
    contracts: [
      { address: contract, abi: v3PositionManagerAbi, functionName: 'positions', args: [tokenId] },
      { address: contract, abi: v3PositionManagerAbi, functionName: 'factory' },
    ],
  })
  if (positions.status !== 'success') return undefined
  const [, , t0, t1, fee, tickLower, tickUpper, liquidity] = positions.result
  const factoryAddress = factory.status === 'success' ? factory.result : undefined
  const isUniswap = Boolean(factoryAddress && v4.v3Factory && isAddressEqual(factoryAddress, v4.v3Factory))
  const [token0, token1] = await Promise.all([fetchTokenInfo(client, v4.chain, getAddress(t0)), fetchTokenInfo(client, v4.chain, getAddress(t1))])
  const position: LpPosition = {
    protocol: isUniswap ? 'Uniswap v3' : 'Uniswap v3 compatible', token0, token1, fee, tickLower, tickUpper, liquidity,
  }
  const [poolState, collected] = await Promise.all([
    (async () => {
      if (!factoryAddress) return undefined
      const pool = await client.readContract({ address: factoryAddress, abi: v3FactoryAbi, functionName: 'getPool', args: [t0, t1, fee] })
      const [sqrtPriceX96, tick] = await client.readContract({ address: pool, abi: v3PoolSlot0Abi, functionName: 'slot0' })
      return { pool, sqrtPriceX96, tick }
    })().catch(() => undefined),
    // What `collect` would pay the owner now: the fees owed plus those earned since the last update. Simulated from
    // the owner (only it may collect), nothing is sent.
    owner
      ? client.simulateContract({
        address: contract, abi: v3PositionManagerAbi, functionName: 'collect', account: owner,
        args: [{ tokenId, recipient: owner, amount0Max: maxUint128, amount1Max: maxUint128 }],
      }).then((r) => r.result).catch(() => undefined)
      : Promise.resolve(undefined),
  ])
  if (poolState) {
    Object.assign(position, { pool: poolState.pool, sqrtPriceX96: poolState.sqrtPriceX96, tick: poolState.tick },
      amountsForLiquidity(poolState.sqrtPriceX96, tickLower, tickUpper, liquidity))
  }
  if (collected) Object.assign(position, { fees0: collected[0], fees1: collected[1] })
  return position
}

/**
 * The liquidity position behind an NFT, or undefined when the contract is not a position manager. The v4
 * PositionManager is recognised by its address; any other contract is tried as a v3 NonfungiblePositionManager.
 */
export async function readLpPosition(client: PublicClient, v4: V4Chain, contract: Address, tokenId: bigint, owner?: Address): Promise<LpPosition | undefined> {
  if (isAddressEqual(contract, v4.positionManager)) return readV4(client, v4, tokenId)
  return readV3(client, v4, contract, tokenId, owner)
}
