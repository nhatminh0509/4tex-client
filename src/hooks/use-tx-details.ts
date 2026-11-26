import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { createPublicClient, http, keccak256, toHex, type Address, type Hex, type PublicClient } from 'viem'
import { V4_BY_ID } from '../v4/chains'
import { TX_CACHE_MS, loadTx, txStaleTime, type LoadedTx } from '../explorer/load-tx'
import { fromExplorers } from '../explorer/tx-sources'
import { forgetNames } from '../explorer/contract-names'
import { clearAbiCache } from '../explorer/resolve-abi'
import { clearSignatureCache } from '../explorer/signatures'
import { decodeTx, type DecodeDeps, type DecodedTx } from '../explorer/decode'
import { decodeRevertWithGuess, replayRevert, type ReplayResult } from '../explorer/revert'
import { erc20Transfers, nftTransfers, wrapTransfers, tokenMetadata, type NftTransfer, type TokenMeta, type TokenTransfer } from '../explorer/transfers'
import { decodeTrace, fetchCallTrace, fetchDefaultTrace, traceUnsupportedReason, type DecodedFrame, type TraceClient, type TraceResult } from '../explorer/trace'
import type { ResolvedAbi } from '../explorer/resolve-abi'
import type { RevertFrame } from '../v4/errors'
import { useAbiFingerprint } from '../lib/abi-store'
import { effectiveRpcUrls } from '../lib/rpc-config'

export type TxDetails = {
  loaded: LoadedTx
  decoded?: DecodedTx
  transfers?: TokenTransfer[]
  /** Wrapping and unwrapping of the chain's wrapped native token, which emits no Transfer (see `wrapTransfers`). */
  wraps?: TokenTransfer[]
  /** ERC-721 and ERC-1155 transfers, in log order. */
  nfts?: NftTransfer[]
  /** Name, symbol and decimals of every token and NFT collection that moved. */
  tokens?: Record<Address, TokenMeta>
  /** Reverted tx: frames decoded from replaying it on the state before its block. */
  revert?: (RevertFrame & { guessed?: boolean })[]
  /** Why `revert` is missing: the replay did not revert (state changed within the block), or it failed. */
  revertNote?: string
  /** Set when decoding failed (for example a malformed pasted ABI); the RPC data above is still valid. */
  decodeError?: string
}

export type TraceDetails =
  | { status: 'ok'; root: DecodedFrame; contracts: Record<Address, ResolvedAbi>; /** Who gave the trace: an explorer, a default trace RPC, or undefined for your RPC. */ source?: string }
  | { status: 'unsupported'; reason: string }
  | { status: 'error'; message: string }

// What an RPC could not do (such as `debug_traceTransaction`) is remembered per list of RPCs, so a changed list is asked again.
export const rpcKey = (chainId: number) => `${chainId}|${effectiveRpcUrls(chainId).join(' ')}`
// Part of the trace query key, so a trace answered by one RPC (say "not offered") is not reused after the RPC changes.
// A hash rather than the URLs, which can carry an API key, and the cache is kept in the browser.
export const rpcId = (chainId: number) => keccak256(toHex(rpcKey(chainId))).slice(0, 18)

/** Name, symbol and decimals of each token: the explorers first, the RPC for the tokens none of them answered. */
async function tokenInfo(client: PublicClient, chainId: number, tokens: Address[], signal: AbortSignal): Promise<Record<Address, TokenMeta>> {
  const unique = [...new Set(tokens)]
  const found = await Promise.all(unique.map(async (token) => ({ token, hit: await fromExplorers(chainId, (s) => s.tokenMeta(chainId, token, signal), signal) })))
  const missing = found.filter((f) => !f.hit).map((f) => f.token)
  const fromRpc = await tokenMetadata(client, missing)
  return Object.fromEntries(found.map(({ token, hit }) => [token, hit ? hit.value : fromRpc[token] ?? {}])) as Record<Address, TokenMeta>
}

async function details(client: PublicClient, chainId: number, hash: Hex, signal: AbortSignal): Promise<TxDetails> {
  const loaded = await loadTx(client, chainId, hash, signal)
  if (loaded.kind !== 'mined') return { loaded }
  return detailsOfMined(client, chainId, loaded, signal, () => replayRevert(client, loaded.tx))
}

/**
 * Decodes a mined (or simulated) transaction's input and logs, and finds its transfers, the tokens that moved and,
 * when it reverted, the reason. `replay` gives the revert data: a mined transaction is replayed on the state before
 * its block, a simulated one already has it.
 */
export async function detailsOfMined(
  client: PublicClient,
  chainId: number,
  loaded: Extract<LoadedTx, { kind: 'mined' }>,
  signal: AbortSignal,
  replay: () => Promise<ReplayResult>,
): Promise<TxDetails> {
  const { tx, receipt } = loaded
  const deps: DecodeDeps = { client, signal }
  const transfers = erc20Transfers(receipt.logs)
  const wrapped = V4_BY_ID.get(chainId)?.wrappedNative
  const wraps = wrapped ? wrapTransfers(receipt.logs, wrapped) : []
  const nfts = nftTransfers(receipt.logs)
  const tokensP = tokenInfo(client, chainId, [...transfers, ...wraps, ...nfts].map((t) => t.token), signal)
  let decoded: DecodedTx | undefined
  let decodeError: string | undefined
  try {
    decoded = await decodeTx(deps, { chainId, to: tx.to, input: tx.input, blockNumber: receipt.blockNumber, logs: receipt.logs })
  } catch (e) {
    if (signal.aborted) throw e
    decodeError = (e as Error).message.split('\n')[0]
  }
  const tokens = await tokensP
  if (receipt.status !== 'reverted' || !tx.to) return { loaded, decoded, transfers, wraps, nfts, tokens, decodeError }
  const replayed = await replay()
  if (replayed.kind !== 'reverted') return { loaded, decoded, transfers, wraps, nfts, tokens, decodeError, revertNote: replayed.note }
  const abis = Object.values(decoded?.contracts ?? {}).flatMap((c) => (c.abi ? [c.abi] : []))
  const revert = await decodeRevertWithGuess(replayed.data, abis, { signal })
  return { loaded, decoded, transfers, wraps, nfts, tokens, decodeError, revert }
}

/**
 * Loads and decodes one transaction. A mined transaction does not change, so what is loaded is kept for
 * `TX_CACHE_MS` and then dropped; only a pending transaction is polled. The block number behind the
 * confirmation count is part of the same snapshot, and `refresh()` loads everything again, also asking the
 * ABI, name and signature sources afresh. The call trace is a separate query that runs only after
 * `loadTrace()`, because `debug_traceTransaction` is heavy for the RPC. The result is decoded again whenever
 * a saved ABI changes, whether on this page or in the ABI library.
 */
export function useTxDetails(chainId: number, hash: Hex | undefined) {
  const client = usePublicClient({ chainId })
  // Part of the query keys: content of the saved ABIs, stable across reloads (see getAbiFingerprint).
  const abiVersion = useAbiFingerprint()
  const [traceFor, setTraceFor] = useState<string>()
  const queryClient = useQueryClient()
  const key = `${chainId}:${hash}`

  const tx = useQuery({
    queryKey: ['tx', chainId, hash, abiVersion],
    enabled: Boolean(client && hash),
    queryFn: ({ signal }) => details(client!, chainId, hash!, signal),
    staleTime: (q) => txStaleTime(q.state.data?.loaded.kind),
    gcTime: TX_CACHE_MS,
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[2] === hash && prevQuery?.queryKey[1] === chainId ? prev : undefined),
    refetchInterval: (q) => (q.state.data?.loaded.kind === 'pending' ? 4_000 : false),
    retry: 1,
  })

  const blockNumber = tx.data?.loaded.kind === 'mined' ? tx.data.loaded.receipt.blockNumber : undefined
  const minedNow = Boolean(client && hash && blockNumber !== undefined)
  // The call tree is loaded with the page from the explorers, then from the chain's default trace RPCs (public
  // endpoints built into the app). The user's own RPCs are asked for a trace only on request, and only when
  // neither has the transaction's trace.
  const scanTrace = useQuery({
    queryKey: ['trace-scan', chainId, hash],
    enabled: minedNow,
    queryFn: async ({ signal }) => {
      const scanned = await fromExplorers(chainId, (s) => s.trace(chainId, hash!, signal), signal)
      if (scanned) return { root: scanned.value, source: scanned.source }
      signal.throwIfAborted()
      return (await fetchDefaultTrace(chainId, hash!, (url) => createPublicClient({ transport: http(url) }) as unknown as TraceClient)) ?? null
    },
    staleTime: TX_CACHE_MS,
    gcTime: TX_CACHE_MS,
    retry: false,
  })
  const traceOn = minedNow && traceFor === key && scanTrace.data === null
  // The raw trace does not depend on ABIs, so saving an ABI only re-decodes it instead of tracing again.
  const rpcTrace = useQuery({
    queryKey: ['trace-raw', chainId, hash, rpcId(chainId)],
    enabled: traceOn,
    queryFn: () => fetchCallTrace(client! as unknown as TraceClient, hash!, rpcKey(chainId)),
    staleTime: TX_CACHE_MS,
    gcTime: TX_CACHE_MS,
    retry: false,
  })
  const raw: TraceResult | undefined = scanTrace.data
    ? { status: 'ok', root: scanTrace.data.root, source: scanTrace.data.source }
    : rpcTrace.data
  const decodedTrace = useQuery({
    queryKey: ['trace', chainId, hash, abiVersion],
    enabled: minedNow && raw?.status === 'ok',
    queryFn: async ({ signal }): Promise<TraceDetails> => {
      if (raw?.status !== 'ok') throw new Error('No trace')
      const { root, contracts } = await decodeTrace({ client: client!, signal }, chainId, raw.root, blockNumber)
      return { status: 'ok', root, contracts, source: raw.source }
    },
    staleTime: TX_CACHE_MS,
    gcTime: TX_CACHE_MS,
    // Keep the previous decoding only while re-decoding the same transaction (after an ABI change).
    placeholderData: (prev, prevQuery) => (prevQuery?.queryKey[1] === chainId && prevQuery?.queryKey[2] === hash ? prev : undefined),
    retry: false,
  })
  // The newest block, for the confirmation count: read once with the rest instead of polled.
  const latest = useQuery({
    queryKey: ['latest-block', chainId],
    enabled: Boolean(client && hash),
    queryFn: async ({ signal }) => {
      const scanned = await fromExplorers(chainId, (s) => s.latestBlock(chainId, signal), signal)
      return scanned ? scanned.value : client!.getBlockNumber()
    },
    staleTime: TX_CACHE_MS,
    gcTime: TX_CACHE_MS,
    retry: 1,
  })

  const traceData: TraceDetails | undefined = raw && raw.status !== 'ok' ? raw : decodedTrace.data
  const trace = {
    data: traceData,
    error: rpcTrace.error ?? decodedTrace.error ?? scanTrace.error,
    isFetching: scanTrace.isFetching || rpcTrace.isFetching || decodedTrace.isFetching,
    refetch: () => { void rpcTrace.refetch() },
  }

  const refresh = () => {
    // Forget what the sources answered, in memory and in the browser, then load everything again.
    clearAbiCache()
    clearSignatureCache()
    const contracts: Record<Address, ResolvedAbi> = { ...(tx.data?.decoded?.contracts ?? {}), ...(traceData?.status === 'ok' ? traceData.contracts : {}) }
    forgetNames(chainId, Object.keys(contracts))
    void queryClient.invalidateQueries({
      predicate: ({ queryKey: k, state }) => {
        const sameTx = k[1] === chainId && k[2] === hash
        if (k[0] === 'tx' || k[0] === 'trace') return sameTx
        // A raw trace of a mined transaction cannot change; only a failed attempt is worth repeating.
        if (k[0] === 'trace-scan') return sameTx
        if (k[0] === 'trace-raw') return sameTx && (state.data as { status?: string } | undefined)?.status !== 'ok'
        if (k[0] === 'latest-block' || k[0] === 'nested-abi' || k[0] === 'contract-name') return k[1] === chainId
        return k[0] === 'nested-signature'
      },
    })
  }

  return {
    tx,
    trace,
    latestBlock: latest.data,
    /** When the transaction data was loaded (ms since the epoch); 0 before the first load. */
    updatedAt: tx.dataUpdatedAt,
    isFetching: tx.isFetching || trace.isFetching || latest.isFetching,
    refresh,
    /** The trace is wanted: asked for, or loaded from an explorer (or still being looked up there). */
    traceRequested: traceFor === key || scanTrace.isPending || Boolean(scanTrace.data),
    /** Set when this RPC already refused the trace method this session. */
    traceUnsupported: traceUnsupportedReason(rpcKey(chainId)),
    loadTrace: () => setTraceFor(key),
  }
}

/** Every fungible token movement of a transaction: its Transfer logs, and wrapping or unwrapping of the native token. */
export const tokenMoves = (data: TxDetails): TokenTransfer[] => [...(data.transfers ?? []), ...(data.wraps ?? [])]

/** What the transaction view reads: the transaction's data and trace, and how to refresh them. A simulation gives the same. */
export type TxDetailsState = ReturnType<typeof useTxDetails>
