import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { keepPreviousData, useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query'
import { formatEther, type Abi, type Address, type Hex } from 'viem'
import { usePublicClient } from 'wagmi'
import { addressTransactions, type AddressTxRow } from '../explorer/address-txs'
import { loadAddressMethods, loadAddressTxs, saveAddressMethods, saveAddressTxs, type AddressTxData } from '../explorer/address-tx-cache'
import { BLOCKSCOUT_HOSTS } from '../explorer/abi-sources'
import { buildCallTrees, isSettled, type CallNode } from '../explorer/call-tree'
import { libraryAbi } from '../explorer/abi-library'
import { isSignatureAnswered, lookupSignatures } from '../explorer/signatures'
import { resolveAbi } from '../explorer/resolve-abi'
import { TX_CACHE_MS } from '../explorer/load-tx'
import { useAbiFingerprint } from '../lib/abi-store'
import { txHref } from '../lib/hash-route'
import { getV4Chain } from '../v4/chains'
import { useT } from '../lib/i18n'
import { CopyButton, shortHex, useDismissable } from './ui'
import { AddressText } from './tx-view/value-view'
import { trimZeros } from './swap-settings'
import { MethodTree } from './method-tree'

const DIRECTION_TAG: Record<AddressTxRow['direction'], string> = {
  IN: 'tag tag-success',
  OUT: 'tag tag-danger',
  SELF: 'tag tag-accent',
}

/** "2 days ago", the way Etherscan shows the age of a transaction. */
function ageOf(timestamp: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.floor(now / 1000) - timestamp)
  const units: [number, string][] = [[31536000, 'year'], [2592000, 'month'], [86400, 'day'], [3600, 'hour'], [60, 'min'], [1, 'sec']]
  const [size, unit] = units.find(([s]) => seconds >= s) ?? [1, 'sec']
  const n = Math.floor(seconds / size)
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`
}

const amount = (wei: bigint, symbol: string) => `${trimZeros(formatEther(wei), 6)} ${symbol}`

/**
 * The transactions of an address, newest first, from the chain's public explorer, in Etherscan's column layout.
 * Shows nothing when the chain has no explorer, the request fails, or the explorer has no transactions for the address.
 */
export function AddressTransactions({ chainId, address, symbol }: { chainId: number; address: Address; symbol: string }) {
  const tr = useT()
  const client = usePublicClient({ chainId })
  const abiVersion = useAbiFingerprint()
  const supported = Boolean(BLOCKSCOUT_HOSTS[chainId])
  // Read once per mount: the pages saved by an earlier visit show at once, and are fetched again only once stale.
  const [saved] = useState(() => loadAddressTxs(chainId, address))
  const txs = useInfiniteQuery({
    queryKey: ['address-txs', chainId, address],
    enabled: supported,
    initialPageParam: undefined as Record<string, string> | undefined,
    queryFn: ({ pageParam, signal }) => addressTransactions(chainId, address, pageParam, signal),
    // Only the first page (the newest 50 transactions) is loaded.
    getNextPageParam: () => undefined,
    initialData: saved?.data,
    initialDataUpdatedAt: saved?.savedAt,
    // A saved page is shown as it is, with no request on load; only "Fetch new" asks the explorer again.
    staleTime: Infinity,
    gcTime: TX_CACHE_MS,
    retry: false,
  })
  useEffect(() => {
    // The page params are the cursors this query passed in, so they are the saved shape.
    if (txs.data && txs.dataUpdatedAt) saveAddressTxs(chainId, address, txs.data as AddressTxData, txs.dataUpdatedAt)
  }, [txs.data, txs.dataUpdatedAt, chainId, address])

  const rows = (txs.data?.pages ?? []).flatMap((page) => page?.rows ?? [])
  // The methods of the transactions not saved yet. Saved ones need no ABI and no signature lookup.
  const [savedMethods, setSavedMethods] = useState(() => loadAddressMethods(chainId, address))
  const unsaved = rows.filter((row) => row.input && row.input.length >= 10 && !savedMethods[row.hash])
  // The contracts those transactions were sent to: their own ABI names the function a selector belongs to.
  const targets = [...new Set(unsaved.flatMap((row) => (row.to ? [row.to] : [])))]
  const abis = useQueries({
    queries: targets.map((target) => ({
      queryKey: ['address-tx-abi', chainId, target, abiVersion],
      enabled: Boolean(client),
      queryFn: ({ signal }) => resolveAbi({ client: client! }, chainId, target, { signal }),
      staleTime: TX_CACHE_MS,
      retry: false,
    })),
  })
  const abiOf = (target: Address | undefined): Abi | undefined => {
    const i = target ? targets.indexOf(target) : -1
    return i < 0 ? undefined : abis[i]?.data?.abi
  }

  // Each transaction's call tree: its own call, then the calls inside its payloads, one tier per level.
  const savedAbis = libraryAbi(chainId)
  const calls = unsaved.map((row) => ({ hash: row.hash, input: row.input!, target: abiOf(row.to), saved: savedAbis }))
  const trees = useQuery({
    queryKey: ['address-tx-trees', chainId, calls.map((c) => c.hash).join(','), abiVersion, abis.map((q) => q.data?.abi?.length ?? 0).join(',')],
    enabled: calls.length > 0 && !abis.some((q) => q.isPending),
    queryFn: async ({ signal }) => {
      const list = await buildCallTrees(calls, (selectors) => lookupSignatures({ selectors }, { signal }))
      return new Map(calls.map((c, i) => [c.hash, list[i]] as const))
    },
    placeholderData: keepPreviousData,
    staleTime: TX_CACHE_MS,
    gcTime: TX_CACHE_MS,
    retry: false,
  })
  // A tree whose names are all known is kept with the page; an incomplete one is read again on the next visit.
  useEffect(() => {
    const complete = [...(trees.data ?? [])].filter((entry): entry is [Hex, CallNode] => Boolean(entry[1]) && isSettled(entry[1], isSignatureAnswered))
    if (complete.length === 0) return
    setSavedMethods((prev) => {
      const next = { ...prev, ...Object.fromEntries(complete) }
      saveAddressMethods(chainId, address, next)
      return next
    })
  }, [trees.data, chainId, address])
  const treeOf = (hash: Hex): CallNode | undefined => savedMethods[hash] ?? trees.data?.get(hash)

  // A failed refresh keeps the rows already shown, so the card and its Fetch new button stay.
  if (!supported) return null

  const card = (body: ReactNode) => (
    <section className="card stack" aria-label={tr('Transactions')}>
      <div className="card-head">
        <h2 className="card-title">{tr('Transactions')}</h2>
        <span className="cluster">
          {rows.length > 0 && <span className="subtle">{tr('{count} shown', { count: rows.length })}</span>}
          {supported && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => txs.refetch()} disabled={txs.isFetching}>
              {txs.isFetching ? tr('Fetching') : tr('Fetch new')}
            </button>
          )}
        </span>
      </div>
      {body}
    </section>
  )

  if (txs.isPending) {
    return card(<span className="cluster subtle"><span className="spinner" />{tr('Loading transactions')}</span>)
  }
  if (rows.length === 0) return null

  return card(
    <>
      <div className="table-wrap">
        <table className="decoded-table address-tx-table">
          <thead>
            <tr>
              <th>Transaction Hash</th>
              <th>Method</th>
              <th>Block</th>
              <th>Age</th>
              <th>From</th>
              <th />
              <th>To</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <TxRow
                key={row.hash}
                row={row}
                chainId={chainId}
                symbol={symbol}
                tree={treeOf(row.hash)}
                pending={trees.isPending}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>,
  )
}

/** A transaction hash that opens a small menu: the full hash with copy, the transaction page and the explorer. */
function TxHashMenu({ hash, chainId, explorer }: { hash: Hex; chainId: number; explorer?: string }) {
  const tr = useT()
  const menu = useDismissable<HTMLSpanElement>()
  return (
    <span className="popover-anchor" ref={menu.ref}>
      <button type="button" className="btn btn-ghost btn-sm mono" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
        {shortHex(hash, 10, 4)}
      </button>
      {menu.open && (
        // The table scrolls sideways, so the menu opens to the right of the hash rather than past the table's left edge.
        <div className="popover" role="dialog" aria-label={tr('Transaction')} style={{ left: 0, right: 'auto' }}>
          <span className="cluster" style={{ alignItems: 'center' }}>
            <span className="mono" title={hash}>{shortHex(hash, 12, 8)}</span>
            <CopyButton value={hash} label={tr('Copy transaction hash')} />
          </span>
          <a className="btn btn-outline" href={txHref(hash, chainId)} onClick={() => menu.setOpen(false)}>{tr('View transaction page')}</a>
          {explorer && (
            <a className="btn btn-outline" href={`${explorer}/tx/${hash}`} target="_blank" rel="noreferrer" onClick={() => menu.setOpen(false)}>{tr('View on explorer')}</a>
          )}
        </div>
      )}
    </span>
  )
}

function TxRow({ row, chainId, symbol, tree, pending }: {
  row: AddressTxRow; chainId: number; symbol: string; tree?: CallNode; pending: boolean
}) {
  const tr = useT()
  const explorer = getV4Chain(chainId).chain.blockExplorers?.default.url
  return (
    <tr>
      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
        <TxHashMenu hash={row.hash} chainId={chainId} explorer={explorer} />
      </td>
      <td style={{ whiteSpace: 'normal' }}>
        <MethodTree tree={tree} fallback={<span className="tag mono">{row.method ? (pending ? '…' : row.method) : tr('Transfer')}</span>} />
      </td>
      <td className="num">{row.block === undefined ? tr('Pending') : row.block.toString()}</td>
      <td style={{ whiteSpace: 'nowrap' }}>
        {row.timestamp === undefined ? '' : (
          <span className="exact-time" tabIndex={0}>
            {ageOf(row.timestamp)}
            <span className="exact-time-text" role="tooltip">
              {new Date(row.timestamp * 1000).toLocaleString(undefined, {
                year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
              })}
            </span>
          </span>
        )}
      </td>
      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
        <AddressText address={row.from} short explorer={explorer} />
      </td>
      <td>
        <span className={DIRECTION_TAG[row.direction]}>{row.direction}</span>
      </td>
      <td className="mono" style={{ whiteSpace: 'nowrap' }}>
        {row.to === undefined
          ? <span className="subtle">{tr('Contract creation')}</span>
          : <AddressText address={row.to} short explorer={explorer} />}
      </td>
      <td className="num" style={{ whiteSpace: 'nowrap' }}>{amount(row.value, symbol)}</td>
    </tr>
  )
}
