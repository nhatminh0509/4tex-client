import { getAddress, isHex, type Address, type Hex, type PublicClient } from 'viem'
import type { V4Chain } from '../v4/chains'
import { DYNAMIC_FEE_FLAG, poolKeyFromId, type LogScanProgress, type PoolKey } from '../v4/pool-key'
import { feePercent } from '../v4/state-view'
import { fetchTokenInfo, type TokenInfo } from '../v4/tokens'
import { v3FactoryAbi, v3PoolAbi } from '../v3/pool'
import { V2_FEE_PIPS, v2FactoryAbi, v2PairAbi } from '../v2/pair'

type PoolBase = { chainId: number; token0: TokenInfo; token1: TokenInfo; source: string }

/** A v4 pool, identified by its PoolId. */
export type V4PoolRef = PoolBase & { version: 'v4'; id: Hex; key: PoolKey }
/** A v3 pool contract from the official factory. */
export type V3PoolRef = PoolBase & { version: 'v3'; id: Address; fee: number; tickSpacing: number }
/** A v2 pair contract from the official factory. */
export type V2PoolRef = PoolBase & { version: 'v2'; id: Address }
export type PoolRef = V4PoolRef | V3PoolRef | V2PoolRef
export type PoolVersion = PoolRef['version']

/** LP fee in pips (1e6 = 100%); undefined for a dynamic-fee v4 pool. */
export function poolFeePips(ref: PoolRef): number | undefined {
  if (ref.version === 'v2') return V2_FEE_PIPS
  if (ref.version === 'v3') return ref.fee
  return ref.key.fee === DYNAMIC_FEE_FLAG ? undefined : ref.key.fee
}

export const poolFeeLabel = (ref: PoolRef) => {
  const pips = poolFeePips(ref)
  return pips === undefined ? 'Dynamic fee' : feePercent(pips)
}

export type InputKind = 'v4-pool-id' | 'pool-address' | 'invalid'

/** 32-byte hex is a v4 PoolId; 20-byte hex is a v2/v3 pool address. */
export function classifyPoolInput(raw: string): InputKind {
  const s = raw.trim()
  if (!isHex(s)) return 'invalid'
  if (s.length === 66) return 'v4-pool-id'
  if (s.length === 42) return 'pool-address'
  return 'invalid'
}

export class PoolInputError extends Error {}

async function tokens(client: PublicClient, v4: V4Chain, a: Address, b: Address) {
  return Promise.all([fetchTokenInfo(client, v4.chain, a), fetchTokenInfo(client, v4.chain, b)])
}

/**
 * Turns a pasted PoolId or pool address into a PoolRef. v2/v3 addresses must belong to the official
 * Uniswap factory on this chain, because the Universal Router derives pool addresses from it.
 */
export async function detectPool(
  client: PublicClient,
  v4: V4Chain,
  raw: string,
  onProgress?: (p: LogScanProgress) => void,
  signal?: AbortSignal,
): Promise<PoolRef> {
  const input = raw.trim()
  const kind = classifyPoolInput(input)
  const chainName = v4.chain.name
  if (kind === 'invalid') throw new PoolInputError('Paste a 32-byte v4 PoolId (0x + 64 hex) or a 20-byte v2/v3 pool address (0x + 40 hex).')

  if (kind === 'v4-pool-id') {
    const found = await poolKeyFromId(client, v4, input as Hex, onProgress, signal)
    const [token0, token1] = await tokens(client, v4, found.key.currency0, found.key.currency1)
    return { version: 'v4', chainId: v4.chain.id, id: input.toLowerCase() as Hex, key: found.key, token0, token1, source: found.source }
  }

  const address = getAddress(input)
  const call = (functionName: 'token0' | 'token1' | 'fee' | 'tickSpacing') => ({ address, abi: v3PoolAbi, functionName }) as const
  const [t0, t1, fee, tickSpacing, reserves] = await client.multicall({
    allowFailure: true,
    contracts: [call('token0'), call('token1'), call('fee'), call('tickSpacing'), { address, abi: v2PairAbi, functionName: 'getReserves' }],
  })
  if (t0.status !== 'success' || t1.status !== 'success') {
    throw new PoolInputError('This address is not a Uniswap v2 or v3 pool.')
  }
  const token0 = getAddress(t0.result as Address)
  const token1 = getAddress(t1.result as Address)

  if (fee.status === 'success' && tickSpacing.status === 'success') {
    const v3Fee = fee.result as number
    const v3TickSpacing = tickSpacing.result as number
    if (!v4.v3Factory) throw new PoolInputError(`Uniswap v3 is not deployed on ${chainName}.`)
    const expected = await client.readContract({ address: v4.v3Factory, abi: v3FactoryAbi, functionName: 'getPool', args: [token0, token1, v3Fee] })
    if (getAddress(expected) !== address) throw new PoolInputError(`This pool was not created by the official Uniswap v3 factory on ${chainName}.`)
    const [i0, i1] = await tokens(client, v4, token0, token1)
    return { version: 'v3', chainId: v4.chain.id, id: address, fee: v3Fee, tickSpacing: v3TickSpacing, token0: i0, token1: i1, source: 'v3 factory' }
  }

  if (reserves.status === 'success') {
    if (!v4.v2Factory) throw new PoolInputError(`Uniswap v2 is not deployed on ${chainName}.`)
    const expected = await client.readContract({ address: v4.v2Factory, abi: v2FactoryAbi, functionName: 'getPair', args: [token0, token1] })
    if (getAddress(expected) !== address) throw new PoolInputError(`This pair was not created by the official Uniswap v2 factory on ${chainName}.`)
    const [i0, i1] = await tokens(client, v4, token0, token1)
    return { version: 'v2', chainId: v4.chain.id, id: address, token0: i0, token1: i1, source: 'v2 factory' }
  }

  throw new PoolInputError('This address is not a Uniswap v2 or v3 pool.')
}
