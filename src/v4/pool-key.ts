import {
  encodeAbiParameters, getAddress, isAddress, keccak256, slice, zeroAddress,
  type Address, type Hex, type PublicClient,
} from 'viem'
import { poolManagerAbi, positionManagerAbi } from './abi'
import type { V4Chain } from './chains'

export type PoolKey = {
  currency0: Address
  currency1: Address
  fee: number
  tickSpacing: number
  hooks: Address
}

/** `fee` value that marks a dynamic-fee pool (LPFeeLibrary.DYNAMIC_FEE_FLAG). */
export const DYNAMIC_FEE_FLAG = 0x800000
const MAX_LP_FEE = 1_000_000
const MAX_TICK_SPACING = 32767

/** PoolId = keccak256(abi.encode(PoolKey)), as in v4-core PoolIdLibrary. */
export function poolIdOf(key: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [
        { type: 'address' }, { type: 'address' }, { type: 'uint24' }, { type: 'int24' }, { type: 'address' },
      ],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  )
}

/** Returns a list of problems; empty means the key is well-formed. */
export function validatePoolKey(key: PoolKey): string[] {
  const errors: string[] = []
  for (const field of ['currency0', 'currency1', 'hooks'] as const) {
    if (!isAddress(key[field], { strict: false })) errors.push(`${field} is not an address`)
  }
  if (errors.length) return errors
  if (BigInt(key.currency0) >= BigInt(key.currency1)) errors.push('currency0 must be numerically lower than currency1')
  if (!Number.isInteger(key.fee) || key.fee < 0 || (key.fee > MAX_LP_FEE && key.fee !== DYNAMIC_FEE_FLAG)) {
    errors.push(`fee must be 0..${MAX_LP_FEE} or ${DYNAMIC_FEE_FLAG} (dynamic)`)
  }
  if (!Number.isInteger(key.tickSpacing) || key.tickSpacing < 1 || key.tickSpacing > MAX_TICK_SPACING) {
    errors.push(`tickSpacing must be 1..${MAX_TICK_SPACING}`)
  }
  return errors
}

export function normalizePoolKey(key: PoolKey): PoolKey {
  return {
    currency0: getAddress(key.currency0),
    currency1: getAddress(key.currency1),
    fee: key.fee,
    tickSpacing: key.tickSpacing,
    hooks: getAddress(key.hooks),
  }
}

export const isNative = (currency: Address) => currency.toLowerCase() === zeroAddress

export type PoolLookup = { key: PoolKey; source: 'position-manager' | 'initialize-log' }

export type LogScanProgress = { from: bigint; to: bigint; head: bigint }

/**
 * Resolves a PoolId to its PoolKey. Tries PositionManager.poolKeys (only knows pools that had a
 * position minted through PositionManager), then falls back to scanning PoolManager Initialize logs.
 * The result is always re-hashed and must match the PoolId.
 */
export async function poolKeyFromId(
  client: PublicClient,
  v4: V4Chain,
  poolId: Hex,
  onProgress?: (p: LogScanProgress) => void,
  signal?: AbortSignal,
): Promise<PoolLookup> {
  const [currency0, currency1, fee, tickSpacing, hooks] = await client.readContract({
    address: v4.positionManager,
    abi: positionManagerAbi,
    functionName: 'poolKeys',
    args: [slice(poolId, 0, 25)],
  })
  if (tickSpacing !== 0) {
    const key = normalizePoolKey({ currency0, currency1, fee, tickSpacing, hooks })
    assertMatches(key, poolId)
    return { key, source: 'position-manager' }
  }

  const key = await scanInitialize(client, v4, poolId, onProgress, signal)
  assertMatches(key, poolId)
  return { key, source: 'initialize-log' }
}

function assertMatches(key: PoolKey, poolId: Hex) {
  const computed = poolIdOf(key)
  if (computed.toLowerCase() !== poolId.toLowerCase()) {
    throw new Error(`PoolKey hash mismatch: expected ${poolId}, got ${computed}`)
  }
}

const INITIAL_CHUNK = 50_000n
const MIN_CHUNK = 500n

async function scanInitialize(
  client: PublicClient,
  v4: V4Chain,
  poolId: Hex,
  onProgress?: (p: LogScanProgress) => void,
  signal?: AbortSignal,
): Promise<PoolKey> {
  signal?.throwIfAborted()
  const head = await client.getBlockNumber()
  let from = v4.poolManagerDeployBlock
  let chunk = INITIAL_CHUNK
  while (from <= head) {
    signal?.throwIfAborted()
    const to = from + chunk - 1n > head ? head : from + chunk - 1n
    onProgress?.({ from, to, head })
    let logs
    try {
      logs = await client.getContractEvents({
        address: v4.poolManager,
        abi: poolManagerAbi,
        eventName: 'Initialize',
        args: { id: poolId },
        fromBlock: from,
        toBlock: to,
      })
    } catch (err) {
      // A cancelled scan must stop here, not shrink the range and keep asking the RPC.
      signal?.throwIfAborted()
      if (chunk <= MIN_CHUNK) throw err
      chunk /= 2n
      continue
    }
    const hit = logs[0]
    // Widen again after a success so one rejected range does not slow the rest of the scan.
    if (chunk < INITIAL_CHUNK) chunk *= 2n
    if (hit) {
      const a = hit.args
      return normalizePoolKey({
        currency0: a.currency0!, currency1: a.currency1!, fee: a.fee!, tickSpacing: a.tickSpacing!, hooks: a.hooks!,
      })
    }
    from = to + 1n
  }
  throw new Error('Pool not found: no Initialize event for this PoolId on this chain')
}
