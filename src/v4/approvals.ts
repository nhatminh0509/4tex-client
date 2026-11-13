import { maxUint160, maxUint256, type Address, type PublicClient } from 'viem'
import { erc20Abi, permit2Abi } from './abi'
import type { V4Chain } from './chains'
import { isNative } from './pool-key'

export const PERMIT2_EXPIRY_SECONDS = 30 * 24 * 60 * 60

export type ApprovalStep =
  | { kind: 'erc20-reset' | 'erc20-to-permit2'; label: string; request: { address: Address; abi: typeof erc20Abi; functionName: 'approve'; args: readonly [Address, bigint] } }
  | { kind: 'permit2-to-router'; label: string; request: { address: Address; abi: typeof permit2Abi; functionName: 'approve'; args: readonly [Address, Address, bigint, number] } }

/**
 * Returns the approvals still missing for the router to pull `amount` of `token` from `owner`:
 * ERC20 allowance to Permit2, then a Permit2 allowance (amount and unexpired) for the router.
 * Native ETH needs none.
 */
export async function pendingApprovals(
  client: PublicClient,
  v4: V4Chain,
  token: Address,
  owner: Address,
  amount: bigint,
  symbol: string,
): Promise<ApprovalStep[]> {
  if (isNative(token)) return []
  const now = Math.floor(Date.now() / 1000)
  const [erc20Allowance, [p2Amount, p2Expiration]] = await Promise.all([
    client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [owner, v4.permit2] }),
    client.readContract({ address: v4.permit2, abi: permit2Abi, functionName: 'allowance', args: [owner, token, v4.universalRouter] }),
  ])
  const steps: ApprovalStep[] = []
  if (erc20Allowance < amount) {
    // USDT-style tokens revert when changing a non-zero allowance to another non-zero value.
    if (erc20Allowance > 0n) {
      steps.push({
        kind: 'erc20-reset',
        label: `Reset ${symbol} allowance for Permit2 to 0`,
        request: { address: token, abi: erc20Abi, functionName: 'approve', args: [v4.permit2, 0n] },
      })
    }
    steps.push({
      kind: 'erc20-to-permit2',
      label: `Approve ${symbol} for Permit2`,
      request: { address: token, abi: erc20Abi, functionName: 'approve', args: [v4.permit2, maxUint256] },
    })
  }
  if (p2Amount < amount || p2Expiration <= now) {
    steps.push({
      kind: 'permit2-to-router',
      label: `Allow router to spend ${symbol} via Permit2`,
      request: { address: v4.permit2, abi: permit2Abi, functionName: 'approve', args: [token, v4.universalRouter, maxUint160, now + PERMIT2_EXPIRY_SECONDS] },
    })
  }
  return steps
}
