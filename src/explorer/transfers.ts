import { decodeEventLog, getAddress, type Address, type Hex } from 'viem'
import { erc20Abi } from '../v4/abi'
import type { RawLog } from './decode'

export type TokenTransfer = { logIndex: number; token: Address; from: Address; to: Address; value: bigint }
export type TokenMeta = { symbol?: string; decimals?: number }

const TRANSFER_TOPIC: Hex = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'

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

/** The subset of a viem public client used to read token metadata. */
export type MetaClient = {
  multicall(args: { contracts: { address: Address; abi: typeof erc20Abi; functionName: 'symbol' | 'decimals' }[]; allowFailure: true }): Promise<{ status: 'success' | 'failure'; result?: unknown }[]>
}

/** Reads symbol and decimals for each token in one multicall; failures leave the fields empty. */
export async function tokenMetadata(client: MetaClient, tokens: Address[]): Promise<Record<Address, TokenMeta>> {
  const unique = [...new Set(tokens)]
  if (unique.length === 0) return {}
  const contracts = unique.flatMap((address) => [
    { address, abi: erc20Abi, functionName: 'symbol' as const },
    { address, abi: erc20Abi, functionName: 'decimals' as const },
  ])
  const results = await client.multicall({ contracts, allowFailure: true }).catch(() => [])
  return Object.fromEntries(unique.map((token, i) => {
    const sym = results[2 * i]
    const dec = results[2 * i + 1]
    return [token, {
      symbol: sym?.status === 'success' && typeof sym.result === 'string' ? sym.result : undefined,
      decimals: dec?.status === 'success' && typeof dec.result === 'number' ? dec.result : undefined,
    }]
  }))
}
