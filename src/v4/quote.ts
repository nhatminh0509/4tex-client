import type { Hex, PublicClient } from 'viem'
import { quoterAbi } from './abi'
import type { V4Chain } from './chains'
import type { PoolKey } from './pool-key'
import type { SwapMode } from './router'

export type Quote = {
  /** exactIn: amount out; exactOut: amount in. */
  amount: bigint
  /** Gas estimate from an on-chain quoter; absent for quotes computed off-chain (v2). */
  gasEstimate?: bigint
}

/**
 * Quotes through V4Quoter via eth_call. The hook sees the Quoter as `msg.sender` here, so a hook that
 * depends on the caller can quote differently than the real router swap; the pre-send simulation of
 * `execute` is the authoritative check.
 */
export async function quoteSingle(
  client: PublicClient,
  v4: V4Chain,
  args: { poolKey: PoolKey; zeroForOne: boolean; mode: SwapMode; amount: bigint; hookData: Hex },
): Promise<Quote> {
  const params = { poolKey: args.poolKey, zeroForOne: args.zeroForOne, exactAmount: args.amount, hookData: args.hookData }
  const { result } = await client.simulateContract({
    address: v4.quoter,
    abi: quoterAbi,
    functionName: args.mode === 'exactIn' ? 'quoteExactInputSingle' : 'quoteExactOutputSingle',
    args: [params],
  })
  return { amount: result[0], gasEstimate: result[1] }
}
