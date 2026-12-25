import { parseMongoDocuments, type MongoDocument, type MongoValue } from './mongo-shell'
import { parseRpcUrl } from './rpc-config'
import { rpcCall, testRpc, type RpcTest } from './rpc-test'

// Checks whether the `currentBlock` saved in a chain's MongoDB document has caught up with the chain.
//
// The delay is measured in time, not in blocks: 100 blocks are 20 minutes on Ethereum and seconds on a fast chain.
// A document is a snapshot, so its `currentBlock` falls behind from the moment it is copied even when everything
// runs well. The time of that block against `lastUpdateBlockAt` tells the two apart: it is how far behind the chain
// was when the document was saved.

/** The delay a chain may have and still count as synced, unless the user sets another. */
export const DEFAULT_ALLOWED_DELAY_MS = 120_000

/** A newest block older than this means the RPC is stuck, or the chain makes no blocks. */
const STUCK_HEAD_MS = 120_000

export type ChainDoc = {
  chainId: number
  currentBlock: bigint
  /** `lastUpdateBlockAt`, in milliseconds. */
  savedAt?: number
  /** `rpcs`, then `additionalRpcs`, without repeats. */
  rpcs: string[]
  /** Fields that may explain a chain that does not move, such as `isDeleted: true`. */
  flags: string[]
}

/** A pasted document: its chain, or the reason it cannot be checked (an English text for `t`). */
export type PastedChain = { name?: string } & ({ doc: ChainDoc; problem?: undefined } | { doc?: undefined; problem: string })

/** A whole number of at least 0, written as a number or as its digits. */
function wholeNumber(value: MongoValue | undefined): bigint | undefined {
  if (typeof value === 'bigint') return value >= 0n ? value : undefined
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : undefined
  return typeof value === 'string' && /^\d+$/.test(value.trim()) ? BigInt(value.trim()) : undefined
}

const urlsOf = (value: MongoValue | undefined): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim()) : []

function readChainDoc(source: MongoDocument): PastedChain {
  const name = typeof source.name === 'string' && source.name.trim() ? source.name.trim() : undefined
  const chainId = wholeNumber(source.chainId)
  if (!chainId || chainId > BigInt(Number.MAX_SAFE_INTEGER)) return { name, problem: 'This document has no valid chainId.' }
  const currentBlock = wholeNumber(source.currentBlock)
  if (currentBlock === undefined) return { name, problem: 'This document has no valid currentBlock.' }
  const rpcs = [...new Set([...urlsOf(source.rpcs), ...urlsOf(source.additionalRpcs)])]
  if (rpcs.length === 0) return { name, problem: 'This document has no URL in rpcs or additionalRpcs.' }
  const saved = source.lastUpdateBlockAt
  return {
    name,
    doc: {
      chainId: Number(chainId), currentBlock, rpcs,
      savedAt: saved instanceof Date ? saved.getTime() : undefined,
      flags: [...(source.isDeleted === true ? ['isDeleted: true'] : []), ...(source.isProcessLog === false ? ['isProcessLog: false'] : [])],
    },
  }
}

/** The chains in the pasted text, in order. Throws a `MongoSyntaxError` when the text cannot be read. */
export const parseChainDocs = (text: string): PastedChain[] => parseMongoDocuments(text).map(readChainDoc)

export type ChainReading = {
  /** What each RPC of the document answered, in the document's order. */
  rpcs: { url: string; test: RpcTest }[]
  /** The newest block among the RPCs that serve this chain. */
  head?: bigint
  /** When the newest block and `currentBlock` were made, in milliseconds. */
  headTime?: number
  currentBlockTime?: number
  /** When the reading was taken, by this device's clock. */
  checkedAt: number
}

/** When a block was made, in milliseconds. Throws when the RPC does not have it. */
async function blockTime(url: string, block: bigint, fetchFn: typeof fetch): Promise<number> {
  const found = (await rpcCall(url, 'eth_getBlockByNumber', [`0x${block.toString(16)}`, false], undefined, fetchFn)) as { timestamp?: string } | null
  if (!found?.timestamp) throw new Error('Block not found')
  return Number(BigInt(found.timestamp)) * 1000
}

/**
 * Asks every RPC of the document for its chain and newest block, and takes the newest one. An RPC that fails or
 * serves another chain is reported and left out. Never throws.
 */
export async function readChain(doc: ChainDoc, fetchFn: typeof fetch = fetch): Promise<ChainReading> {
  const rpcs = await Promise.all(doc.rpcs.map(async (url) => {
    const { error } = parseRpcUrl(url)
    return { url, test: error ? { ok: false, ms: 0, error } : await testRpc(url, doc.chainId, fetchFn) }
  }))
  const usable = rpcs
    .flatMap(({ url, test }) => (test.ok && test.block !== undefined ? [{ url, block: test.block }] : []))
    .sort((a, b) => (a.block < b.block ? 1 : a.block > b.block ? -1 : 0))
  const checkedAt = Date.now()
  for (const { url, block } of usable) {
    if (block < doc.currentBlock) break
    try {
      const [headTime, currentBlockTime] = await Promise.all([blockTime(url, block, fetchFn), blockTime(url, doc.currentBlock, fetchFn)])
      return { rpcs, head: block, headTime, currentBlockTime, checkedAt }
    } catch {
      // This RPC does not serve the blocks themselves: ask the next one.
    }
  }
  return { rpcs, head: usable[0]?.block, checkedAt }
}

/**
 * - `synced`: `currentBlock` is within the allowed delay of the newest block.
 * - `outdated`: it was when the document was saved, but the document is too old to tell about now.
 * - `stopped`: it was when saved, but other documents pasted with it were saved well after it.
 * - `behind`: it is too far behind, and already was when saved (or when that is not known).
 * - `ahead`: it is past the newest block of the RPCs.
 * - `stuck`: it is level with the RPCs, but their newest block is old.
 * - `unknown`: the RPCs did not give enough to tell.
 */
export type SyncStatus = 'synced' | 'outdated' | 'stopped' | 'behind' | 'ahead' | 'stuck' | 'unknown'

export type Verdict = {
  status: SyncStatus
  /** Blocks from `currentBlock` to the newest one; negative when it is ahead. */
  blocks?: bigint
  /** How far `currentBlock` is behind the newest block, in milliseconds. */
  delay?: number
  /** How far it was behind when the document was saved, in milliseconds. */
  delayWhenSaved?: number
}

/** `newestSave` is the latest `lastUpdateBlockAt` among the documents pasted together. */
export function judgeSync(
  doc: Pick<ChainDoc, 'currentBlock' | 'savedAt'>,
  reading: Pick<ChainReading, 'head' | 'headTime' | 'currentBlockTime' | 'checkedAt'>,
  { allowedDelay = DEFAULT_ALLOWED_DELAY_MS, newestSave = doc.savedAt }: { allowedDelay?: number; newestSave?: number } = {},
): Verdict {
  const { head, headTime, currentBlockTime, checkedAt } = reading
  if (head === undefined) return { status: 'unknown' }
  const blocks = head - doc.currentBlock
  if (blocks < 0n) return { status: 'ahead', blocks }
  if (headTime === undefined || currentBlockTime === undefined) return { status: 'unknown', blocks }

  const delay = headTime - currentBlockTime
  // Block times are whole seconds, so a block can seem to be made just after it was saved.
  const delayWhenSaved = doc.savedAt === undefined ? undefined : Math.max(0, doc.savedAt - currentBlockTime)
  const status = (): SyncStatus => {
    if (delay > allowedDelay) {
      if (doc.savedAt === undefined || delayWhenSaved! > allowedDelay) return 'behind'
      return newestSave !== undefined && newestSave - doc.savedAt > allowedDelay ? 'stopped' : 'outdated'
    }
    return checkedAt - headTime > STUCK_HEAD_MS ? 'stuck' : 'synced'
  }
  return { status: status(), blocks, delay, delayWhenSaved }
}
