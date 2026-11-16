import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { sliceHex, type Address, type Hex } from 'viem'
import { useAbiFingerprint } from '../../lib/abi-store'
import { libraryAbi, libraryAbiName } from '../../explorer/abi-library'
import { decodeCall, type Decoded } from '../../explorer/decode'
import { TX_CACHE_MS } from '../../explorer/load-tx'
import { decodeNestedCall, guessNestedCall, looksLikeCalldata, withAbiName, type NestedContext } from '../../explorer/nested'
import { resolveAbi, type ResolvedAbi } from '../../explorer/resolve-abi'
import { lookupSignatures } from '../../explorer/signatures'

const Ctx = createContext<(NestedContext & { abiVersion: string }) | undefined>(undefined)

/** The network of the transaction being shown, for components deep in the page that only know an address. */
export const useTxChainId = () => useContext(Ctx)?.chainId

/** What the page needs to decode `bytes` values as calls: this transaction's ABIs plus the saved library. */
export function NestedDecodeProvider({ chainId, contracts, children }: {
  chainId: number
  contracts: Record<Address, ResolvedAbi>
  children: ReactNode
}) {
  const abiVersion = useAbiFingerprint()
  const value = useMemo(
    () => ({ chainId, contracts, library: libraryAbi(chainId), libraryName: (selector: Hex) => libraryAbiName(chainId, selector), abiVersion }),
    // `abiVersion` changes when a saved ABI does, which is when `libraryAbi` returns a new array.
    [chainId, contracts, abiVersion],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export type NestedState = {
  decoded?: Decoded
  /** The likely target was looked up and no explorer has an ABI for it. */
  noAbi: boolean
  /** Looking up the target's ABI or the signature is still running. */
  pending: boolean
  /** The value is shaped like calldata (selector plus whole words), so a failure to decode is worth reporting. */
  shaped: boolean
}

/**
 * Decodes a `bytes` value as a call, in this order: ABIs already known (this transaction, saved, shipped),
 * the ABI of the likely target (`hint`) fetched from the explorers (cached per address), then a public
 * signature database, whose answer is marked as a guess. Only calldata-shaped values go to the network.
 */
export function useNestedCall(data: Hex, hint?: Address): NestedState {
  const ctx = useContext(Ctx)
  const client = usePublicClient({ chainId: ctx?.chainId })
  const shaped = looksLikeCalldata(data)
  const local = useMemo(() => (ctx ? decodeNestedCall(data, ctx, hint) : undefined), [ctx, data, hint])

  const resolveOn = Boolean(ctx && client && hint && shaped && !local)
  const remote = useQuery({
    queryKey: ['nested-abi', ctx?.chainId, hint, ctx?.abiVersion],
    enabled: resolveOn,
    queryFn: ({ signal }) => resolveAbi({ client: client! }, ctx!.chainId, hint!, { signal }),
    staleTime: TX_CACHE_MS,
    gcTime: TX_CACHE_MS,
    retry: false,
  })
  const fetched = useMemo(
    () => {
      const r = remote.data
      const d = r?.abi && r.source ? decodeCall(r.abi, data, r.source) : undefined
      return d && r?.source === 'user' ? withAbiName(d, r.abiName) : d
    },
    [remote.data, data],
  )

  const selector = shaped ? sliceHex(data, 0, 4) : undefined
  // Asked only after the target's ABI had its chance, so a verified ABI is never replaced by a guess.
  const sigOn = Boolean(ctx && selector && !local && !fetched && (!resolveOn || !remote.isPending))
  const signatures = useQuery({
    queryKey: ['nested-signature', selector],
    enabled: sigOn,
    queryFn: ({ signal }) => lookupSignatures({ selectors: [selector!] }, { signal }),
    staleTime: TX_CACHE_MS,
    gcTime: TX_CACHE_MS,
    retry: false,
  })
  const guessed = useMemo(() => {
    const candidates = selector ? signatures.data?.get(selector.toLowerCase() as Hex) : undefined
    return candidates ? guessNestedCall(data, candidates) : undefined
  }, [signatures.data, selector, data])

  const decoded = local ?? fetched ?? guessed
  return {
    decoded,
    noAbi: remote.isSuccess && !remote.data?.abi,
    pending: !decoded && ((resolveOn && remote.isPending) || (sigOn && signatures.isPending)),
    shaped,
  }
}
