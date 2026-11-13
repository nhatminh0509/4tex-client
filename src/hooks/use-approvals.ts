import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import type { Address } from 'viem'
import { getV4Chain } from '../v4/chains'
import { pendingApprovals } from '../v4/approvals'

export function useApprovals(chainId: number, token: Address, owner: Address | undefined, amount: bigint | undefined, symbol: string) {
  const client = usePublicClient({ chainId })
  return useQuery({
    queryKey: ['approvals', chainId, token, owner, amount?.toString()],
    enabled: !!client && !!owner && !!amount && amount > 0n,
    queryFn: () => pendingApprovals(client!, getV4Chain(chainId), token, owner!, amount!, symbol),
  })
}
