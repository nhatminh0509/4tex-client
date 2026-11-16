import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import type { Address } from 'viem'
import { useTxChainId } from '../components/tx-view/nested-context'
import { builtinName } from '../explorer/builtin-abis'
import { lookupContractName, type NameClient } from '../explorer/contract-name-lookup'
import { SOURCE_TITLE, nameLabel, normalizeAddress, readName, useNamesVersion } from '../explorer/contract-names'

export type ContractNameInfo = { label?: string; title?: string }

/**
 * The name to show for a contract: a Uniswap contract this app knows, else a name learned from the
 * explorers or the token itself, remembered in this browser. With `lookup`, an address nobody has asked
 * about yet is looked up (once; the answer, even "none", is cached); without it only what is already known
 * is shown, which keeps lists of addresses free of requests. The network defaults to the transaction's.
 */
export function useContractName(address: Address, opts: { chainId?: number; lookup?: boolean } = {}): ContractNameInfo {
  const txChain = useTxChainId()
  const chainId = opts.chainId ?? txChain
  const lookup = opts.lookup ?? true
  const client = usePublicClient({ chainId })
  const version = useNamesVersion()
  const rec = useMemo(() => (chainId === undefined ? undefined : readName(chainId, address)), [chainId, address, version])
  const builtin = chainId === undefined ? undefined : builtinName(chainId, address)
  const asked = Boolean(builtin || rec?.name || rec?.implementationName || rec?.tokenChecked)

  useQuery({
    queryKey: ['contract-name', chainId, normalizeAddress(address)],
    enabled: Boolean(lookup && chainId !== undefined && client && !asked),
    queryFn: () => lookupContractName(client as unknown as NameClient, chainId!, address),
    staleTime: Infinity,
    retry: false,
  })

  if (builtin) return { label: builtin, title: 'A Uniswap contract this app knows' }
  const label = nameLabel(rec)
  if (!label) return {}
  const from = rec?.source ? SOURCE_TITLE[rec.source] ?? rec.source : undefined
  return { label, title: `${from ? `Name from ${from}. ` : ''}${rec?.implementation ? `Implementation: ${rec.implementation}` : ''}`.trim() || undefined }
}
