import {
  formatBlock, formatTransaction, formatTransactionReceipt, getAddress, hexToBigInt, isHex,
  type Address, type Block, type Hex, type Log, type Transaction, type TransactionReceipt,
} from 'viem'
import { BLOCKSCOUT_HOSTS, etherscanApiKey, fetchJson } from './abi-sources'
import type { CallFrame } from './trace'
import type { TokenMeta } from './transfers'

// Transaction data from block explorers, used before the RPC. Each source answers in its own format; the
// mappers below turn it into the viem shapes the page reads. Only the fields the page reads are filled in
// (for example no signature parts and no `cumulativeGasUsed`), so the rest is absent rather than invented.

/** A mined transaction with its receipt and block, as an explorer reports them. */
export type ExplorerTx = { tx: Transaction; receipt: TransactionReceipt; block: Block }

/**
 * One explorer. Every method gives `undefined` when the explorer does not have the answer (not indexed yet, or
 * not on this chain) and throws when the request failed (network, timeout, rate limit, bad key).
 */
export type ExplorerSource = {
  name: string
  supports: (chainId: number) => boolean
  mined: (chainId: number, hash: Hex, signal?: AbortSignal) => Promise<ExplorerTx | undefined>
  /** The call tree in geth's `callTracer` format. */
  trace: (chainId: number, hash: Hex, signal?: AbortSignal) => Promise<CallFrame | undefined>
  latestBlock: (chainId: number, signal?: AbortSignal) => Promise<bigint | undefined>
  tokenMeta: (chainId: number, token: Address, signal?: AbortSignal) => Promise<TokenMeta | undefined>
}

const TX_TYPES = ['legacy', 'eip2930', 'eip1559', 'eip4844', 'eip7702'] as const
const MAX_PAGES = 20

/** A Blockscout v2 field that may be a number, a numeric string or null. */
const bigOrUndef = (v: unknown) => (v === null || v === undefined || v === '' ? undefined : BigInt(String(v)))
const timestampOf = (iso: string) => BigInt(Math.floor(Date.parse(iso.replace(/(\.\d{3})\d+/, '$1')) / 1000))

// ---- Blockscout (API v2, one host per chain in BLOCKSCOUT_HOSTS) ----

type BsAddress = { hash: string } | null
type BsTx = {
  hash: string; block_number: number | null; position: number | null; status: 'ok' | 'error' | null; nonce: number
  from: BsAddress; to: BsAddress; created_contract: BsAddress; raw_input: Hex; value: string
  gas_limit: string; gas_used: string | null; gas_price: string | null; max_fee_per_gas: string | null
  max_priority_fee_per_gas: string | null; type: number | null
}
type BsLog = { address: { hash: string }; topics: (string | null)[]; data: Hex; index: number; block_number: number; transaction_hash: Hex }
type BsBlock = { height: number; hash: Hex; timestamp: string; base_fee_per_gas: string | number | null }

function blockscoutSource(): ExplorerSource {
  const api = (chainId: number, path: string, signal?: AbortSignal) =>
    fetchJson(`https://${BLOCKSCOUT_HOSTS[chainId]}/api/v2${path}`, signal)

  // Every page of a list endpoint. Stops with an error rather than returning part of a list.
  async function allItems<T>(chainId: number, path: string, signal?: AbortSignal): Promise<T[] | undefined> {
    const out: T[] = []
    let query = ''
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await api(chainId, path + query, signal) as { items?: T[]; next_page_params?: Record<string, unknown> | null } | undefined
      if (!body) return page === 0 ? undefined : out
      out.push(...(body.items ?? []))
      if (!body.next_page_params) return out
      query = '?' + new URLSearchParams(Object.entries(body.next_page_params).map(([k, v]) => [k, String(v)])).toString()
    }
    throw new Error(`Blockscout: more than ${MAX_PAGES} pages of ${path}`)
  }

  return {
    name: 'Blockscout',
    supports: (chainId) => Boolean(BLOCKSCOUT_HOSTS[chainId]),
    async mined(chainId, hash, signal) {
      const t = await api(chainId, `/transactions/${hash}`, signal) as BsTx | undefined
      // Not indexed yet, or still pending (no block): the RPC decides.
      if (!t || t.block_number === null || t.status === null || t.gas_price === null || t.gas_used === null) return undefined
      const [bsBlock, logs] = await Promise.all([
        api(chainId, `/blocks/${t.block_number}`, signal) as Promise<BsBlock | undefined>,
        allItems<BsLog>(chainId, `/transactions/${hash}/logs`, signal),
      ])
      if (!bsBlock || !logs || t.hash.toLowerCase() !== hash) return undefined
      const blockHash = bsBlock.hash
      const blockNumber = BigInt(t.block_number)
      const position = t.position ?? 0
      const from = getAddress(t.from!.hash)
      const to = t.to ? getAddress(t.to.hash) : null
      const type = TX_TYPES[t.type ?? 0] ?? 'legacy'
      const tx = {
        hash, nonce: BigInt(t.nonce), from, to, value: BigInt(t.value), input: t.raw_input, gas: BigInt(t.gas_limit),
        gasPrice: BigInt(t.gas_price!), maxFeePerGas: bigOrUndef(t.max_fee_per_gas), maxPriorityFeePerGas: bigOrUndef(t.max_priority_fee_per_gas),
        type, blockHash, blockNumber, transactionIndex: position, chainId,
      } as unknown as Transaction
      const receipt = {
        transactionHash: hash, transactionIndex: position, blockHash, blockNumber, from, to, type,
        status: t.status === 'ok' ? 'success' : 'reverted',
        gasUsed: BigInt(t.gas_used!), effectiveGasPrice: BigInt(t.gas_price!),
        contractAddress: t.created_contract ? getAddress(t.created_contract.hash) : null,
        logs: logs.map((l): Log => ({
          address: getAddress(l.address.hash), topics: l.topics.filter((x): x is Hex => typeof x === 'string') as [Hex, ...Hex[]],
          data: l.data, logIndex: l.index, blockHash, blockNumber: BigInt(l.block_number), transactionHash: hash,
          transactionIndex: position, removed: false,
        })),
      } as unknown as TransactionReceipt
      const block = {
        number: BigInt(bsBlock.height), hash: blockHash, timestamp: timestampOf(bsBlock.timestamp),
        baseFeePerGas: bigOrUndef(bsBlock.base_fee_per_gas) ?? null,
      } as unknown as Block
      return { tx, receipt, block }
    },
    async trace(chainId, hash, signal) {
      // Some Blockscout instances answer in geth's callTracer shape, others (Ethereum) in Parity's flat list.
      const body = await api(chainId, `/transactions/${hash}/raw-trace`, signal) as unknown
      if (Array.isArray(body)) return parityToFrame(body as ParityEntry[])
      const root = body as CallFrame | undefined
      return root && typeof root === 'object' && isHex(root.input) ? root : undefined
    },
    async latestBlock(chainId, signal) {
      const body = await api(chainId, '/blocks', signal) as { items?: { height: number }[] } | undefined
      const height = body?.items?.[0]?.height
      return height === undefined ? undefined : BigInt(height)
    },
    async tokenMeta(chainId, token, signal) {
      const body = await api(chainId, `/tokens/${token}`, signal) as { name?: string | null; symbol?: string | null; decimals?: string | null } | undefined
      const meta: TokenMeta = {
        name: body?.name || undefined,
        symbol: body?.symbol || undefined,
        decimals: body?.decimals === null || body?.decimals === undefined ? undefined : Number(body.decimals),
      }
      return meta.name || meta.symbol || meta.decimals !== undefined ? meta : undefined
    },
  }
}

// ---- Parity trace list (`action`, `result`, `traceAddress`), one entry per call, parents before children ----

type ParityEntry = {
  type: 'call' | 'create' | 'suicide' | 'reward'
  action: { callType?: string; from: Address; to?: Address; input?: Hex; init?: Hex; value?: Hex; gas?: Hex; refundAddress?: Address; balance?: Hex }
  result?: { gasUsed?: Hex; output?: Hex; address?: Address; code?: Hex } | null
  error?: string
  traceAddress: number[]
}

/** Turns the flat list into the call tree the trace decoder reads. A frame that errored has no output. */
export function parityToFrame(entries: ParityEntry[]): CallFrame | undefined {
  // Lexicographic order puts every parent before its children and siblings in call order.
  const sorted = [...entries].filter((e) => e.type !== 'reward').sort((a, b) => {
    for (let i = 0; i < Math.min(a.traceAddress.length, b.traceAddress.length); i++) {
      if (a.traceAddress[i] !== b.traceAddress[i]) return a.traceAddress[i] - b.traceAddress[i]
    }
    return a.traceAddress.length - b.traceAddress.length
  })
  const frames = new Map<string, CallFrame>()
  let root: CallFrame | undefined
  for (const e of sorted) {
    const isCreate = e.type === 'create'
    const isSuicide = e.type === 'suicide'
    const frame: CallFrame = {
      type: isCreate ? 'CREATE' : isSuicide ? 'SELFDESTRUCT' : (e.action.callType ?? 'call').toUpperCase(),
      from: e.action.from,
      to: isCreate ? e.result?.address : isSuicide ? e.action.refundAddress : e.action.to,
      value: isSuicide ? e.action.balance : e.action.value,
      gas: e.action.gas,
      gasUsed: e.result?.gasUsed,
      input: (isCreate ? e.action.init : isSuicide ? undefined : e.action.input) ?? '0x',
      output: isCreate ? e.result?.code : e.result?.output,
      error: e.error,
      calls: [],
    }
    const key = e.traceAddress.join('.')
    frames.set(key, frame)
    if (e.traceAddress.length === 0) {
      root = frame
      continue
    }
    const parent = frames.get(e.traceAddress.slice(0, -1).join('.'))
    if (!parent) return undefined
    parent.calls!.push(frame)
  }
  return root
}

// ---- Etherscan-compatible APIs (Etherscan API V2, Routescan): `module=proxy` answers in JSON-RPC shape ----

type ScanUrl = (chainId: number, params: Record<string, string>) => string

function etherscanLike(name: string, url: ScanUrl, supports: (chainId: number) => boolean): ExplorerSource {
  // `undefined` for a null result (unknown hash or block); throws for a `status "0"` error.
  async function call(chainId: number, params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
    const body = await fetchJson(url(chainId, params), signal) as { result?: unknown; error?: { message?: string }; status?: string } | undefined
    if (!body) throw new Error(`${name}: no answer`)
    if (body.error) throw new Error(`${name}: ${body.error.message ?? 'RPC error'}`)
    if (body.status === '0' && typeof body.result === 'string') throw new Error(`${name}: ${body.result}`)
    return body.result ?? undefined
  }

  return {
    name,
    supports,
    async mined(chainId, hash, signal) {
      const [rawTx, rawReceipt] = await Promise.all([
        call(chainId, { module: 'proxy', action: 'eth_getTransactionByHash', txhash: hash }, signal),
        call(chainId, { module: 'proxy', action: 'eth_getTransactionReceipt', txhash: hash }, signal),
      ]) as [Parameters<typeof formatTransaction>[0] | undefined, Parameters<typeof formatTransactionReceipt>[0] | undefined]
      if (!rawTx || !rawReceipt || !rawReceipt.blockNumber || rawTx.hash?.toLowerCase() !== hash) return undefined
      const rawBlock = await call(chainId, { module: 'proxy', action: 'eth_getBlockByNumber', tag: rawReceipt.blockNumber, boolean: 'false' }, signal) as Parameters<typeof formatBlock>[0] | undefined
      if (!rawBlock) return undefined
      return { tx: formatTransaction(rawTx), receipt: formatTransactionReceipt(rawReceipt), block: formatBlock(rawBlock) }
    },
    // These APIs have no call tree in this form; the RPC's trace is used instead.
    async trace() {
      return undefined
    },
    async latestBlock(chainId, signal) {
      const hex = await call(chainId, { module: 'proxy', action: 'eth_blockNumber' }, signal)
      return typeof hex === 'string' && isHex(hex) ? hexToBigInt(hex) : undefined
    },
    async tokenMeta() {
      return undefined
    },
  }
}

const etherscanV2: ScanUrl = (chainId, params) =>
  `https://api.etherscan.io/v2/api?${new URLSearchParams({ chainid: String(chainId), ...params, apikey: etherscanApiKey })}`

/** Routescan's Etherscan-compatible API, without a key, for the chains it serves. Checked on 2026-11-16. */
const ROUTESCAN_CHAINS = new Set([1, 43114, 81457])
const routescan: ScanUrl = (chainId, params) =>
  `https://api.routescan.io/v2/network/mainnet/evm/${chainId}/etherscan/api?${new URLSearchParams(params)}`

/** Explorers in the order they are tried. Etherscan needs `VITE_ETHERSCAN_API_KEY`; without it the source is skipped. */
export const EXPLORER_SOURCES: readonly ExplorerSource[] = [
  blockscoutSource(),
  etherscanLike('Etherscan', etherscanV2, () => Boolean(etherscanApiKey)),
  etherscanLike('Routescan', routescan, (chainId) => ROUTESCAN_CHAINS.has(chainId)),
]

/**
 * The first explorer that gives an answer for `pick`, with its name. An explorer that fails is skipped, so a
 * down or rate-limited one does not stop the next. Returns `undefined` when none answers.
 */
export async function fromExplorers<T>(
  chainId: number,
  pick: (source: ExplorerSource) => Promise<T | undefined>,
  signal?: AbortSignal,
): Promise<{ value: T; source: string } | undefined> {
  for (const source of EXPLORER_SOURCES) {
    if (!source.supports(chainId)) continue
    if (signal?.aborted) throw signal.reason
    try {
      const value = await pick(source)
      if (value !== undefined) return { value, source: source.name }
    } catch (e) {
      if (signal?.aborted) throw e
    }
  }
  return undefined
}
