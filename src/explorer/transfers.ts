import { decodeEventLog, getAddress, parseAbi, toEventSelector, type Address, type Hex } from 'viem'
import { erc20Abi } from '../v4/abi'
import type { RawLog } from './decode'

/**
 * One movement of a fungible token. `kind` marks the wrapped native token being minted for native currency
 * ('wrap': it comes out of the token contract) or burned for it ('unwrap': it goes into the token contract).
 */
export type TokenTransfer = { logIndex: number; token: Address; from: Address; to: Address; value: bigint; kind?: 'wrap' | 'unwrap' }
/** What a block explorer shows for a token: its name and symbol, and decimals for a fungible token. */
export type TokenMeta = { name?: string; symbol?: string; decimals?: number }

/**
 * One NFT moving: an ERC-721 token, or an amount of one ERC-1155 token id. A batch transfer gives one entry per
 * id, all with the log's index. `amount` is 1 for ERC-721.
 */
export type NftTransfer = {
  logIndex: number
  standard: 'ERC-721' | 'ERC-1155'
  token: Address
  from: Address
  to: Address
  tokenId: bigint
  amount: bigint
}

const TRANSFER_TOPIC: Hex = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const erc1155Abi = parseAbi([
  'event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)',
  'event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values)',
])
const TRANSFER_SINGLE = toEventSelector(erc1155Abi[0])
const TRANSFER_BATCH = toEventSelector(erc1155Abi[1])
/** The address in an indexed address topic. */
const topicAddress = (topic: Hex) => getAddress(`0x${topic.slice(26)}`)

/**
 * ERC-721 `Transfer` logs (the token id is a fourth topic, where ERC-20 puts the amount in the data) and ERC-1155
 * `TransferSingle` / `TransferBatch` logs, in log order.
 */
export function nftTransfers(logs: readonly RawLog[]): NftTransfer[] {
  const out: NftTransfer[] = []
  logs.forEach((log, i) => {
    const logIndex = log.logIndex ?? i
    const topic = log.topics[0]?.toLowerCase()
    try {
      if (topic === TRANSFER_TOPIC && log.topics.length === 4) {
        out.push({
          logIndex, standard: 'ERC-721', token: getAddress(log.address),
          from: topicAddress(log.topics[1]!), to: topicAddress(log.topics[2]!), tokenId: BigInt(log.topics[3]!), amount: 1n,
        })
      } else if (topic === TRANSFER_SINGLE || topic === TRANSFER_BATCH) {
        const { eventName, args } = decodeEventLog({ abi: erc1155Abi, topics: log.topics as [Hex, ...Hex[]], data: log.data, strict: true })
        const ids = eventName === 'TransferSingle' ? [args.id] : args.ids
        const amounts = eventName === 'TransferSingle' ? [args.value] : args.values
        ids.forEach((tokenId, k) => out.push({
          logIndex, standard: 'ERC-1155', token: getAddress(log.address), from: args.from, to: args.to, tokenId, amount: amounts[k] ?? 0n,
        }))
      }
    } catch {
      // A non-standard event sharing the topic: not a transfer we can read.
    }
  })
  return out
}

/** ERC20 `Transfer` logs in log order. ERC721 transfers (token id in a fourth topic) are left out. */
export function erc20Transfers(logs: readonly RawLog[]): TokenTransfer[] {
  const out: TokenTransfer[] = []
  logs.forEach((log, i) => {
    if (log.topics[0]?.toLowerCase() !== TRANSFER_TOPIC || log.topics.length !== 3) return
    try {
      const { args } = decodeEventLog({ abi: erc20Abi, eventName: 'Transfer', topics: log.topics as [Hex, ...Hex[]], data: log.data, strict: true })
      out.push({ logIndex: log.logIndex ?? i, token: getAddress(log.address), from: args.from, to: args.to, value: args.value })
    } catch {
      // Non-standard event sharing the topic: not a transfer we can read.
    }
  })
  return out
}

const wethAbi = parseAbi([
  'event Deposit(address indexed dst, uint256 wad)',
  'event Withdrawal(address indexed src, uint256 wad)',
])
const DEPOSIT = toEventSelector(wethAbi[0])
const WITHDRAWAL = toEventSelector(wethAbi[1])

/**
 * The wrapping and unwrapping of the chain's wrapped native token (WETH), in log order. WETH emits no Transfer
 * for them, only Deposit and Withdrawal, so without these the native currency going in or out of WETH would
 * have no token movement on the other side. Only the given token's logs are read: other contracts use the same
 * event names for other things.
 */
export function wrapTransfers(logs: readonly RawLog[], wrappedNative: Address): TokenTransfer[] {
  const out: TokenTransfer[] = []
  logs.forEach((log, i) => {
    if (log.address.toLowerCase() !== wrappedNative.toLowerCase() || log.topics.length !== 2) return
    const topic = log.topics[0]?.toLowerCase()
    if (topic !== DEPOSIT && topic !== WITHDRAWAL) return
    try {
      const token = getAddress(log.address)
      const logIndex = log.logIndex ?? i
      const { eventName, args } = decodeEventLog({ abi: wethAbi, topics: log.topics as [Hex, ...Hex[]], data: log.data, strict: true })
      if (eventName === 'Deposit') out.push({ logIndex, token, from: token, to: args.dst, value: args.wad, kind: 'wrap' })
      else out.push({ logIndex, token, from: args.src, to: token, value: args.wad, kind: 'unwrap' })
    } catch {
      // A non-standard event sharing the topic.
    }
  })
  return out
}

/** The subset of a viem public client used to read token metadata. */
export type MetaClient = {
  multicall(args: { contracts: { address: Address; abi: typeof erc20Abi; functionName: 'name' | 'symbol' | 'decimals' }[]; allowFailure: true }): Promise<{ status: 'success' | 'failure'; result?: unknown }[]>
}

/**
 * Reads name, symbol and decimals for each token in one multicall; failures leave the fields empty (an NFT
 * collection has no decimals, and some ERC-1155 contracts have no name or symbol either).
 */
export async function tokenMetadata(client: MetaClient, tokens: Address[]): Promise<Record<Address, TokenMeta>> {
  const unique = [...new Set(tokens)]
  if (unique.length === 0) return {}
  const contracts = unique.flatMap((address) => [
    { address, abi: erc20Abi, functionName: 'name' as const },
    { address, abi: erc20Abi, functionName: 'symbol' as const },
    { address, abi: erc20Abi, functionName: 'decimals' as const },
  ])
  const results = await client.multicall({ contracts, allowFailure: true }).catch(() => [])
  const text = (r: { status: string; result?: unknown } | undefined) => (r?.status === 'success' && typeof r.result === 'string' && r.result ? r.result : undefined)
  return Object.fromEntries(unique.map((token, i) => {
    const dec = results[3 * i + 2]
    return [token, {
      name: text(results[3 * i]),
      symbol: text(results[3 * i + 1]),
      decimals: dec?.status === 'success' && typeof dec.result === 'number' ? dec.result : undefined,
    }]
  }))
}
