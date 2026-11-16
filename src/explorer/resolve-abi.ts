import { getAddress, toEventSignature, toFunctionSignature, type Abi, type AbiItem, type Address } from 'viem'
import { loadAbiRecord } from '../lib/abi-store'
import { SCAN_SOURCES, type AbiSource, type ScanAbi, type ScanFetcher } from './abi-sources'
import { builtinAbi } from './builtin-abis'
import { saveName } from './contract-names'
import { readProxyImplementation, type ProxyClient } from './proxy'

export type ResolvedAbi = {
  /** Proxy and implementation ABIs merged; undefined when no source knows the contract. */
  abi?: Abi
  /** Source of the ABI that decoded the contract's own entries (the implementation's for an unverified proxy). */
  source?: AbiSource
  implementation?: Address
  implementationSource?: AbiSource
  /** When `source` is `user`: the name, in the ABI library, of the ABI aliased to this contract. */
  abiName?: string
  /** The contract's name as an explorer shows it (a proxy's own name), when an explorer knows it. */
  name?: string
  implementationName?: string
}

export type ResolveDeps = {
  client: ProxyClient
  /** Explorer sources in order; defaults to Sourcify, Blockscout, Etherscan. */
  sources?: readonly { name: AbiSource; fetch: ScanFetcher }[]
  /** Pasted ABI lookup; defaults to the browser store. */
  userAbi?: (chainId: number, address: Address) => Abi | undefined
}

type ScanHit = { name: AbiSource; result: ScanAbi } | null

// Explorer answers do not change within a session, so each address is fetched at most once. The shared
// lookup is not tied to any one caller's AbortSignal (a cancelled caller would otherwise cache a miss);
// each source has its own timeout instead.
const scanCache = new Map<string, Promise<ScanHit>>()

export function clearAbiCache() {
  scanCache.clear()
}

/** True when the explorers' answer for this address is remembered, that is, it was not lost to a transient failure. */
export const isScanSettled = (chainId: number, address: Address) => scanCache.has(`${chainId}:${address}`)

/** The first explorer that has the contract, shared per address for the session. Learned names are cached in the browser. */
export function scanContract(chainId: number, address: Address, sources: NonNullable<ResolveDeps['sources']>): Promise<ScanHit> {
  const key = `${chainId}:${address}`
  let hit = scanCache.get(key)
  if (!hit) {
    let transient = false
    hit = (async () => {
      for (const s of sources) {
        const result = await s.fetch(chainId, address).catch(() => { transient = true; return undefined })
        if (result) return { name: s.name, result }
      }
      return null
    })()
    scanCache.set(key, hit)
    // A miss caused by a timeout, rate limit or outage is not remembered: the next decode asks again.
    void hit.then((h) => {
      if (!h && transient) scanCache.delete(key)
      const { name, implementations, implementationName } = h?.result ?? {}
      if (h && (name || implementationName)) saveName(chainId, address, { name, implementation: implementations?.[0], implementationName, source: h.name })
    })
  }
  return hit
}

const itemKey = (item: AbiItem): string => {
  try {
    if (item.type === 'function') return `f:${toFunctionSignature(item)}`
    if (item.type === 'event') return `e:${toEventSignature(item)}`
    if (item.type === 'error') return `x:${toFunctionSignature({ ...item, type: 'function', outputs: [], stateMutability: 'pure' })}`
    return item.type
  } catch {
    return JSON.stringify(item)
  }
}

/** Concatenates ABIs, keeping the first item for each signature. */
export function mergeAbis(...abis: (Abi | undefined)[]): Abi {
  const seen = new Set<string>()
  const out: AbiItem[] = []
  for (const abi of abis) {
    for (const item of abi ?? []) {
      const k = itemKey(item as AbiItem)
      if (seen.has(k)) continue
      seen.add(k)
      out.push(item as AbiItem)
    }
  }
  return out as Abi
}

/** Proxy slots at the tx block; when the RPC keeps no history for that block, at the latest block. */
async function readImplementation(client: ProxyClient, address: Address, blockNumber?: bigint) {
  try {
    return await readProxyImplementation(client, address, blockNumber)
  } catch {
    return blockNumber === undefined ? undefined : readProxyImplementation(client, address).catch(() => undefined)
  }
}

async function ownAbi(deps: ResolveDeps, chainId: number, address: Address, signal?: AbortSignal) {
  // An injected lookup (tests) has no names; the default one is the alias saved in the browser.
  const record = deps.userAbi ? undefined : loadAbiRecord(chainId, address)
  const user = deps.userAbi ? deps.userAbi(chainId, address) : record?.abi
  if (user) return { abi: user, source: 'user' as const, final: true, implementations: [] as Address[], abiName: record?.name }
  const builtin = builtinAbi(chainId, address)
  if (builtin) return { abi: builtin, source: 'built-in' as const, final: true, implementations: [] as Address[] }
  if (signal?.aborted) throw signal.reason
  const hit = await scanContract(chainId, address, deps.sources ?? SCAN_SOURCES)
  if (hit) {
    const { abi, implementations, name, implementationName } = hit.result
    return { abi, source: hit.name, final: false, implementations, name, implementationName }
  }
  return { abi: undefined, source: undefined, final: false, implementations: [] as Address[], name: undefined, implementationName: undefined }
}

/**
 * The best ABI for a contract: the ABI the user pasted (used as is), the ABI this app ships, then
 * Sourcify, Blockscout and Etherscan. A proxy's ABI is merged with its implementation's, found from the
 * explorer's proxy data or the proxy storage slots at `blockNumber`.
 */
export async function resolveAbi(
  deps: ResolveDeps,
  chainId: number,
  rawAddress: Address,
  opts: { blockNumber?: bigint; signal?: AbortSignal } = {},
): Promise<ResolvedAbi> {
  const address = getAddress(rawAddress)
  const own = await ownAbi(deps, chainId, address, opts.signal)
  if (own.final) return { abi: own.abi, source: own.source, abiName: own.abiName }
  const { name } = own

  // Explorers report the implementation of a verified proxy themselves, so the storage slots are read
  // only for contracts no explorer knows (3 storage reads each, kept off verified contracts).
  const implementation = own.implementations[0] ?? (own.abi ? undefined : await readImplementation(deps.client, address, opts.blockNumber))
  if (!implementation || implementation === address) return { abi: own.abi, source: own.source, name }

  const impl = await ownAbi(deps, chainId, implementation, opts.signal)
  const implementationName = impl.name ?? own.implementationName
  // A proxy no explorer knows still gets labelled by its implementation, found from the storage slots.
  if (!own.name && implementationName) saveName(chainId, address, { implementation, implementationName, source: impl.source })
  if (!impl.abi) return { abi: own.abi, source: own.source, implementation, name, implementationName }
  return {
    abi: mergeAbis(impl.abi, own.abi),
    source: own.source ?? impl.source,
    implementation,
    implementationSource: impl.source,
    // An unverified proxy whose implementation has an ABI of yours decodes with that ABI.
    abiName: !own.source && impl.source === 'user' ? impl.abiName : undefined,
    name,
    implementationName,
  }
}
