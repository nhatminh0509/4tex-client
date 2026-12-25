import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { sliceHex, type Abi, type Address, type Hex } from 'viem'
import { useAbiFingerprint } from '../../lib/abi-store'
import { libraryAbi, libraryAbiName } from '../../explorer/abi-library'
import { decodeCall, type Decoded } from '../../explorer/decode'
import { TX_CACHE_MS } from '../../explorer/load-tx'
import { decodeNestedCall, guessNestedCall, looksLikeCalldata, withAbiName, type NestedContext } from '../../explorer/nested'
import { mergeAbis, resolveAbi, type ResolvedAbi } from '../../explorer/resolve-abi'
import { itemSelector } from '../../explorer/selectors'
import { lookupSignatures } from '../../explorer/signatures'

const Ctx = createContext<(NestedContext & { abiVersion: string; manual: boolean }) | undefined>(undefined)

// How many calls deep the value being rendered sits: 0 for the parameters of the top-level call.
const LevelCtx = createContext(0)
export const useNestedLevel = () => useContext(LevelCtx)
export function NestedLevelProvider({ level, children }: { level: number; children: ReactNode }) {
  return <LevelCtx.Provider value={level}>{children}</LevelCtx.Provider>
}

/** Whether calls below the first nested level wait for a press on "Decode" instead of decoding on their own. */
export const useNestedManual = () => Boolean(useContext(Ctx)?.manual)

/** The network of the transaction being shown, for components deep in the page that only know an address. */
export const useTxChainId = () => useContext(Ctx)?.chainId

const NO_CONTRACTS: Record<Address, ResolvedAbi> = {}

/** What the page needs to decode `bytes` values as calls: this transaction's ABIs plus the saved library. */
export function NestedDecodeProvider({ chainId, contracts = NO_CONTRACTS, extra, manual = false, children }: {
  chainId: number
  /** The ABIs of a transaction's contracts; none on a page that shows no transaction. */
  contracts?: Record<Address, ResolvedAbi>
  /** An ABI outside the library (the decoder's chosen ABI), searched by selector before the library. */
  extra?: { abi: Abi; name?: string }
  /** Decode only the first nested level by itself; deeper calls wait for "Decode". */
  manual?: boolean
  children: ReactNode
}) {
  const abiVersion = useAbiFingerprint()
  const value = useMemo(() => {
    const extraSelectors = new Set(extra?.abi.map((item) => itemSelector(item)).filter(Boolean))
    return {
      chainId,
      contracts,
      library: extra ? mergeAbis(extra.abi, libraryAbi(chainId)) : libraryAbi(chainId),
      libraryName: (selector: Hex) => (extra && extraSelectors.has(selector.toLowerCase() as Hex) ? extra.name : libraryAbiName(chainId, selector)),
      abiVersion,
      manual,
    }
    // `abiVersion` changes when a saved ABI does, which is when `libraryAbi` returns a new array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainId, contracts, extra, abiVersion, manual])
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
export function useNestedCall(data: Hex, hint?: Address, active = true): NestedState {
  const ctx = useContext(Ctx)
  const client = usePublicClient({ chainId: ctx?.chainId })
  const shaped = looksLikeCalldata(data)
  // Inactive: nothing is decoded or fetched until the caller asks for it.
  const local = useMemo(() => (ctx && active ? decodeNestedCall(data, ctx, hint) : undefined), [ctx, data, hint, active])

  const resolveOn = Boolean(ctx && client && hint && shaped && !local && active)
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
  const sigOn = Boolean(ctx && selector && active && !local && !fetched && (!resolveOn || !remote.isPending))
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
