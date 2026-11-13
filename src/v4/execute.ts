import type { Address, PublicClient } from 'viem'
import { universalRouterAbi } from './abi'
import type { V4Chain } from './chains'
import { encodeV4Swap, type SwapRequest } from './router'
import type { RouterPlan } from '../router/commands'

/** Universal Router `execute(commands, inputs, deadline)` call for any router plan. */
export function executeCall(v4: V4Chain, plan: RouterPlan, deadline: bigint) {
  return {
    address: v4.universalRouter,
    abi: universalRouterAbi,
    functionName: 'execute' as const,
    args: [plan.commands, plan.inputs, deadline] as const,
    value: plan.value,
  }
}

export function buildExecute(v4: V4Chain, req: SwapRequest, deadline: bigint) {
  return executeCall(v4, encodeV4Swap(req), deadline)
}

/** Simulates the exact router call from the user's address; throws the revert if it would fail. */
export async function simulateSwap(client: PublicClient, v4: V4Chain, req: SwapRequest, deadline: bigint, account: Address) {
  const call = buildExecute(v4, req, deadline)
  await client.simulateContract({ ...call, account })
  return call
}

export const deadlineIn = (minutes: number) => BigInt(Math.floor(Date.now() / 1000) + Math.round(minutes * 60))
