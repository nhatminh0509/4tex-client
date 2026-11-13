import type { Address, PublicClient } from 'viem'
import { universalRouterAbi } from './abi'
import type { V4Chain } from './chains'
import { encodeV4Swap, type SwapRequest } from './router'

export function buildExecute(v4: V4Chain, req: SwapRequest, deadline: bigint) {
  const { commands, inputs, value } = encodeV4Swap(req)
  return {
    address: v4.universalRouter,
    abi: universalRouterAbi,
    functionName: 'execute' as const,
    args: [commands, inputs, deadline] as const,
    value,
  }
}

/** Simulates the exact router call from the user's address; throws the revert if it would fail. */
export async function simulateSwap(client: PublicClient, v4: V4Chain, req: SwapRequest, deadline: bigint, account: Address) {
  const call = buildExecute(v4, req, deadline)
  await client.simulateContract({ ...call, account })
  return call
}

export const deadlineIn = (minutes: number) => BigInt(Math.floor(Date.now() / 1000) + Math.round(minutes * 60))
