import {
  TransactionNotFoundError, TransactionReceiptNotFoundError, isHash, type Block, type Hex, type PublicClient,
  type Transaction, type TransactionReceipt,
} from 'viem'
import { fromExplorers } from './tx-sources'

export type LoadedTx =
  | { kind: 'invalid' }
  | { kind: 'not-found' }
  | { kind: 'pending'; tx: Transaction }
  /** `source` is the explorer that answered, or `RPC`. */
  | { kind: 'mined'; tx: Transaction; receipt: TransactionReceipt; block?: Block; source: string }

/** How long a mined transaction's page data is kept before it is loaded again (Refresh loads it at once). */
export const TX_CACHE_MS = 5 * 60 * 1000

/**
 * How long a loaded result stays fresh. A mined transaction does not change, so it is kept for
 * `TX_CACHE_MS`. Anything else (pending, not found yet, invalid) must be asked again, so it is never fresh.
 */
export const txStaleTime = (kind: LoadedTx['kind'] | undefined) => (kind === 'mined' ? TX_CACHE_MS : 0)

/** Blocks on top of the transaction's block, itself included: at least 1 for a mined transaction. */
export function confirmationsOf(latest: bigint | undefined, blockNumber: bigint): bigint | undefined {
  if (latest === undefined) return undefined
  return latest >= blockNumber ? latest - blockNumber + 1n : 1n
}

/** Normalises user input to a tx hash, or undefined when it is not one. */
export function parseTxHash(input: string): Hex | undefined {
  const v = input.trim()
  return isHash(v) ? (v.toLowerCase() as Hex) : undefined
}

/**
 * Reads a transaction, its receipt and its block (for the timestamp). A mined transaction comes from the
 * explorers when one has it; the RPC answers when none does, and is the only source for a pending one.
 */
export async function loadTx(client: PublicClient, chainId: number, input: string, signal?: AbortSignal): Promise<LoadedTx> {
  const hash = parseTxHash(input)
  if (!hash) return { kind: 'invalid' }
  const scanned = await fromExplorers(chainId, (s) => s.mined(chainId, hash, signal), signal)
  if (scanned) return { kind: 'mined', ...scanned.value, source: scanned.source }
  const [tx, receipt] = await Promise.all([
    client.getTransaction({ hash }).catch((e) => {
      if (e instanceof TransactionNotFoundError) return undefined
      throw e
    }),
    client.getTransactionReceipt({ hash }).catch((e) => {
      if (e instanceof TransactionReceiptNotFoundError) return undefined
      throw e
    }),
  ])
  if (!tx) return { kind: 'not-found' }
  if (!receipt) return { kind: 'pending', tx }
  const block = await client.getBlock({ blockHash: receipt.blockHash }).catch(() => undefined)
  return { kind: 'mined', tx, receipt, block, source: 'RPC' }
}
