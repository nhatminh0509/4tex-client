import { getAddress, isAddress, isHex, type Address, type Hex } from 'viem'
import { BLOCKSCOUT_HOSTS, fetchJson, blockscoutJson } from './abi-sources'

// Who deployed a contract, and in which transaction. Read from public indexes only (Sourcify for verified
// contracts, Blockscout for the rest): finding it on chain would mean scanning history.

export type ContractCreator = { creator: Address; tx?: Hex; source: string }

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const txHash = (v: unknown) => {
  const t = text(v)
  return t && isHex(t) && t.length === 66 ? (t as Hex) : undefined
}

/** Sourcify's deployment record of a verified contract; undefined when Sourcify does not know the contract. */
export async function sourcifyCreator(chainId: number, contract: Address, signal?: AbortSignal): Promise<ContractCreator | undefined> {
  const body = await fetchJson(`https://sourcify.dev/server/v2/contract/${chainId}/${contract}?fields=deployment`, signal) as
    { deployment?: { deployer?: unknown; transactionHash?: unknown } } | undefined
  const deployer = text(body?.deployment?.deployer)
  if (!deployer || !isAddress(deployer)) return undefined
  return { creator: getAddress(deployer), tx: txHash(body?.deployment?.transactionHash), source: 'Sourcify' }
}

/** Blockscout's creator of a contract; undefined when the chain has no Blockscout or it does not know one. */
export async function blockscoutCreator(chainId: number, contract: Address, signal?: AbortSignal): Promise<ContractCreator | undefined> {
  const host = BLOCKSCOUT_HOSTS[chainId]
  if (!host) return undefined
  const body = await blockscoutJson(chainId, `/addresses/${contract}`, signal) as Record<string, unknown> | undefined
  const creator = text(body?.creator_address_hash)
  if (!creator || !isAddress(creator)) return undefined
  return { creator: getAddress(creator), tx: txHash(body?.creation_transaction_hash) ?? txHash(body?.creation_tx_hash), source: 'Blockscout' }
}

const NOT_FOUND = new Error('not found')

/**
 * The first source that knows the creator, asking all at once so a slow one does not hold up a quick answer.
 * Undefined when every source answered that it does not know; throws when none knew and at least one failed.
 */
export async function contractCreator(
  chainId: number,
  contract: Address,
  signal?: AbortSignal,
  sources = [sourcifyCreator, blockscoutCreator],
): Promise<ContractCreator | undefined> {
  try {
    return await Promise.any(sources.map((s) => s(chainId, contract, signal).then((r) => r ?? Promise.reject(NOT_FOUND))))
  } catch (e) {
    const failures = e instanceof AggregateError ? e.errors.filter((x) => x !== NOT_FOUND) : [e]
    if (failures.length === 0) return undefined
    throw failures[0]
  }
}
