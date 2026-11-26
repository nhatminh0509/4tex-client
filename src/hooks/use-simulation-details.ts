import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { createPublicClient, http, type PublicClient } from 'viem'
import { TX_CACHE_MS } from '../explorer/load-tx'
import { forgetNames } from '../explorer/contract-names'
import { clearAbiCache, type ResolvedAbi } from '../explorer/resolve-abi'
import { clearSignatureCache } from '../explorer/signatures'
import { simulateTx, traceCallOf, type SimulateTxClient } from '../explorer/simulate-tx'
import { decodeTrace, fetchDefaultTraceCall, fetchTraceCall, traceCallKey, traceUnsupportedReason, type TraceClient, type TraceResult } from '../explorer/trace'
import { useAbiFingerprint } from '../lib/abi-store'
import type { SimulationQuery } from '../lib/simulation-query'
import { detailsOfMined, rpcId, rpcKey, type TraceDetails, type TxDetailsState } from './use-tx-details'

/** A stable text for a simulation, for query keys: the same call on the same block is the same simulation. */
const simulationKey = (sim: SimulationQuery | undefined) =>
  sim ? JSON.stringify(sim, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)) : ''

/**
 * Runs a simulation and decodes it as `useTxDetails` decodes a mined transaction, so the transaction view shows it
 * the same way. The call runs with eth_simulateV1 on top of the simulation's block, on the app's RPC for the chain
 * or the RPC the link names. A simulation on a fixed block does not change, so it is kept until Refresh. The call
 * trace (debug_traceCall) is asked only on request, from the user's RPC, then the chain's public trace RPC.
 */
export function useSimulationDetails(chainId: number, sim: SimulationQuery | undefined): TxDetailsState {
  const appClient = usePublicClient({ chainId })
  const client = useMemo(
    () => (sim?.rpc ? createPublicClient({ transport: http(sim.rpc) }) as unknown as PublicClient : appClient),
    [sim?.rpc, appClient],
  )
  const abiVersion = useAbiFingerprint()
  const queryClient = useQueryClient()
  const [traceFor, setTraceFor] = useState<string>()
  const simKey = simulationKey(sim)
  const key = `${chainId}:${simKey}`
  // A named RPC is its own: its trace support is remembered apart, and a public trace RPC would trace another chain state.
  const ownRpc = sim?.rpc ? `${chainId}|${sim.rpc}` : rpcKey(chainId)

  const tx = useQuery({
    queryKey: ['sim-tx', chainId, simKey, abiVersion],
    enabled: Boolean(client && sim),
    queryFn: async ({ signal }) => {
      const { loaded, replay } = await simulateTx(client as unknown as SimulateTxClient, sim!)
      return detailsOfMined(client!, chainId, loaded, signal, async () => replay)
    },
    staleTime: Infinity,
    gcTime: TX_CACHE_MS,
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === chainId && prevQuery?.queryKey[2] === simKey ? prev : undefined),
    retry: false,
  })

  const rawTraceKey = ['sim-trace-raw', chainId, simKey, sim?.rpc ? 'own' : rpcId(chainId)]
  // A trace already loaded (in this visit, or brought back from the page cache after a reload) is shown again.
  const traceCached = queryClient.getQueryState(rawTraceKey)?.status === 'success'
  const traceWanted = traceFor === key || traceCached
  const traceOn = Boolean(client && sim) && traceWanted
  const rawTrace = useQuery({
    queryKey: rawTraceKey,
    enabled: traceOn,
    queryFn: async (): Promise<TraceResult> => {
      const request = traceCallOf(sim!)
      const own = await fetchTraceCall(client as unknown as TraceClient, request, ownRpc)
      if (own.status === 'ok' || sim?.rpc) return own
      const fallback = await fetchDefaultTraceCall(chainId, request, (url) => createPublicClient({ transport: http(url) }) as unknown as TraceClient)
      return fallback ? { status: 'ok', root: fallback.root, source: fallback.source } : own
    },
    staleTime: Infinity,
    gcTime: TX_CACHE_MS,
    retry: false,
  })
  const raw = rawTrace.data
  const decodedTrace = useQuery({
    queryKey: ['sim-trace', chainId, simKey, abiVersion],
    enabled: traceOn && raw?.status === 'ok',
    queryFn: async ({ signal }): Promise<TraceDetails> => {
      if (raw?.status !== 'ok') throw new Error('No trace')
      const { root, contracts } = await decodeTrace({ client: client!, signal }, chainId, raw.root, sim?.block)
      return { status: 'ok', root, contracts, source: raw.source }
    },
    staleTime: Infinity,
    gcTime: TX_CACHE_MS,
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === chainId && prevQuery?.queryKey[2] === simKey ? prev : undefined),
    retry: false,
  })

  const traceData: TraceDetails | undefined = raw && raw.status !== 'ok' ? raw : decodedTrace.data
  const trace = {
    data: traceData,
    error: rawTrace.error ?? decodedTrace.error,
    isFetching: rawTrace.isFetching || decodedTrace.isFetching,
    refetch: () => { void rawTrace.refetch() },
  }

  const refresh = () => {
    // Forget what the sources answered, then run the simulation (and the trace, when loaded) again.
    clearAbiCache()
    clearSignatureCache()
    const contracts: Record<string, ResolvedAbi> = { ...(tx.data?.decoded?.contracts ?? {}), ...(traceData?.status === 'ok' ? traceData.contracts : {}) }
    forgetNames(chainId, Object.keys(contracts))
    void queryClient.invalidateQueries({
      predicate: ({ queryKey: k }) => {
        if (k[0] === 'sim-tx' || k[0] === 'sim-trace' || k[0] === 'sim-trace-raw') return k[1] === chainId && k[2] === simKey
        if (k[0] === 'nested-abi' || k[0] === 'contract-name') return k[1] === chainId
        return k[0] === 'nested-signature'
      },
    })
  }

  return {
    tx,
    trace,
    latestBlock: undefined,
    updatedAt: tx.dataUpdatedAt,
    isFetching: tx.isFetching || trace.isFetching,
    refresh,
    traceRequested: traceWanted,
    traceUnsupported: traceUnsupportedReason(traceCallKey(ownRpc)),
    loadTrace: () => setTraceFor(key),
  }
}
