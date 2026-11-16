import { parseAbi, type Address } from 'viem'
import { SCAN_SOURCES, cleanName } from './abi-sources'
import { normalizeAddress, readName, saveName, type NameRecord } from './contract-names'
import { isScanSettled, scanContract, type ResolveDeps } from './resolve-abi'

const nameAbi = parseAbi(['function name() view returns (string)'])

/** The part of a viem public client needed to read a token's name. */
export type NameClient = {
  readContract(args: { address: Address; abi: typeof nameAbi; functionName: 'name' }): Promise<unknown>
}

/**
 * The name of a contract, from the browser's cache or else from the explorers (the same lookup that finds
 * its ABI, so nothing extra is fetched when the ABI was needed anyway), then from the token's own `name()`.
 * What is learned is cached in the browser; a lookup that found nothing is cached too, for a shorter time.
 */
export async function lookupContractName(
  client: NameClient | undefined,
  chainId: number,
  rawAddress: Address,
  sources: NonNullable<ResolveDeps['sources']> = SCAN_SOURCES,
): Promise<NameRecord | undefined> {
  const address = normalizeAddress(rawAddress)
  const known = readName(chainId, address)
  if (known?.name || known?.implementationName || known?.tokenChecked) return known

  await scanContract(chainId, address, sources).catch(() => undefined)
  // An explorer that timed out or rate-limited says nothing about the contract: do not remember "no name".
  const settled = isScanSettled(chainId, address)
  const found = readName(chainId, address)
  if (found?.name || found?.implementationName) return found

  let token: string | undefined
  if (client) {
    try {
      token = cleanName(await client.readContract({ address, abi: nameAbi, functionName: 'name' }))
    } catch {
      // Not an ERC-20 (or the RPC refused): no name from here.
    }
  }
  if (token) saveName(chainId, address, { name: token, source: 'token', tokenChecked: true })
  else if (settled) saveName(chainId, address, { tokenChecked: true })
  return readName(chainId, address)
}
