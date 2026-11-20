import { getAddress, isAddress, isHex, type Address, type Hex } from 'viem'
import { BLOCKSCOUT_HOSTS, blockscoutJson } from './abi-sources'

// Transactions sent or received by an address, from the chain's Blockscout API (public, no key). An explorer
// that does not index the chain, or has no such host, gives nothing; the caller then shows no list.

export type AddressTxDirection = 'IN' | 'OUT' | 'SELF'

export type AddressTxRow = {
  hash: Hex
  /** Undefined while the transaction is pending. */
  block?: bigint
  /** Unix seconds, when the explorer reports the block time. */
  timestamp?: number
  /** The 4-byte selector of the call, when the input has one. */
  method?: Hex
  /** The whole input, which holds the calls of a batch. */
  input?: Hex
  from: Address
  to?: Address
  direction: AddressTxDirection
  value: bigint
  /** gas used times gas price, when the explorer reports both. */
  fee?: bigint
}

/** One page. `next` holds the query parameters of the following page, absent on the last one. */
export type AddressTxPage = { rows: AddressTxRow[]; next?: Record<string, string> }

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null
const text = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined)
const bigOf = (v: unknown) => {
  const s = text(v)
  return s !== undefined && /^\d+$/.test(s) ? BigInt(s) : undefined
}
const addressOf = (v: unknown) => {
  const h = isObject(v) ? text(v.hash) : undefined
  return h !== undefined && isAddress(h, { strict: false }) ? getAddress(h) : undefined
}

/** Maps one Blockscout transaction item, or undefined when it lacks the hash or the sender. */
export function mapAddressTx(raw: unknown, address: Address): AddressTxRow | undefined {
  if (!isObject(raw)) return undefined
  const hash = text(raw.hash)
  const from = addressOf(raw.from)
  if (!hash || !isHex(hash) || !from) return undefined
  const to = addressOf(raw.to)
  const me = getAddress(address)
  const direction: AddressTxDirection = from === me && to === me ? 'SELF' : from === me ? 'OUT' : 'IN'
  const block = typeof raw.block_number === 'number' ? BigInt(raw.block_number) : undefined
  const time = text(raw.timestamp)
  const timestamp = time ? Math.floor(Date.parse(time) / 1000) : undefined
  const gasUsed = bigOf(raw.gas_used)
  const gasPrice = bigOf(raw.gas_price)
  const input = text(raw.raw_input)
  const method = input && isHex(input) && input.length >= 10 ? (input.slice(0, 10) as Hex) : undefined
  return {
    hash: hash.toLowerCase() as Hex,
    block,
    timestamp: timestamp !== undefined && Number.isFinite(timestamp) ? timestamp : undefined,
    method,
    input: input && isHex(input) ? input : undefined,
    from,
    to,
    direction,
    value: bigOf(raw.value) ?? 0n,
    fee: gasUsed !== undefined && gasPrice !== undefined ? gasUsed * gasPrice : undefined,
  }
}

/**
 * One page of the address's transactions, newest first. Pass the previous page's `next` to get the following one.
 * Undefined when the chain has no Blockscout host or the explorer does not know the address.
 */
export async function addressTransactions(
  chainId: number, address: Address, cursor?: Record<string, string>, signal?: AbortSignal,
): Promise<AddressTxPage | undefined> {
  const host = BLOCKSCOUT_HOSTS[chainId]
  if (!host) return undefined
  const query = cursor ? `?${new URLSearchParams(cursor).toString()}` : ''
  const body = await blockscoutJson(chainId, `/addresses/${address}/transactions${query}`, signal)
  if (!isObject(body)) return undefined
  const items = Array.isArray(body.items) ? body.items : []
  const rows = items.flatMap((raw) => {
    const row = mapAddressTx(raw, address)
    return row ? [row] : []
  })
  const params = isObject(body.next_page_params) ? body.next_page_params : undefined
  const next = params ? Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) : undefined
  return { rows, next }
}
