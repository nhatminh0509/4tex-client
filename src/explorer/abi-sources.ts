import { getAddress, isAddress, zeroAddress, type Abi, type Address } from 'viem'

/** Where a decoded item's ABI came from. `guessed` means a public signature database, not a verified ABI. */
export type AbiSource = 'user' | 'library' | 'built-in' | 'sourcify' | 'blockscout' | 'etherscan' | 'guessed'

/**
 * A verified ABI from an explorer, with the implementations it reports when the contract is a proxy, and the
 * contract's name (and its implementation's) as the explorer shows them.
 */
export type ScanAbi = { abi: Abi; implementations: Address[]; name?: string; implementationName?: string }

export type ScanFetcher = (chainId: number, address: Address, signal?: AbortSignal) => Promise<ScanAbi | undefined>

const TIMEOUT_MS = 8_000

// Blockscout API hosts that answered `/api/v2/smart-contracts/<address>` with JSON from a browser on
// 2026-11-13 (curl gets a Cloudflare challenge on some of them; browsers pass), and Robinhood on 2026-11-16.
// Chains without a working public instance are left out: Zora, X Layer, BNB, Monad, Tempo (Avalanche and
// Blast are served by Routescan instead).
export const BLOCKSCOUT_HOSTS: Readonly<Record<number, string>> = {
  1: 'eth.blockscout.com',
  10: 'explorer.optimism.io',
  130: 'unichain.blockscout.com',
  137: 'polygon.blockscout.com',
  480: 'worldchain-mainnet.explorer.alchemy.com',
  1301: 'unichain-sepolia.blockscout.com',
  1868: 'soneium.blockscout.com',
  4326: 'megaeth.blockscout.com',
  4663: 'robinhoodchain.blockscout.com',
  8453: 'base.blockscout.com',
  42161: 'arbitrum.blockscout.com',
  42220: 'celo.blockscout.com',
  57073: 'explorer.inkonchain.com',
  84532: 'base-sepolia.blockscout.com',
  421614: 'arbitrum-sepolia.blockscout.com',
  11155111: 'eth-sepolia.blockscout.com',
}

export const etherscanApiKey: string = (import.meta.env?.VITE_ETHERSCAN_API_KEY as string | undefined)?.trim() ?? ''

/**
 * GET a JSON body. 404 gives undefined (the explorer does not know the contract: a definite answer); any
 * other failure (network, timeout, 429, 5xx) throws, so callers can tell a miss from a transient error.
 */
// Blockscout's Pro API takes a free key per account; it is read from the build env, so it is visible in the bundle.
export const blockscoutApiKey: string = (import.meta.env?.VITE_BLOCKSCOUT_API_KEY as string | undefined)?.trim() ?? ''

/**
 * A GET on a chain's Blockscout v2 API, `path` like `/addresses/<address>`, with its query string if any. With a key
 * the Pro API of the chain is asked first; the public instance answers when there is no key, when the Pro call fails,
 * or when it has no answer.
 */
export async function blockscoutJson(chainId: number, path: string, signal?: AbortSignal): Promise<unknown> {
  if (blockscoutApiKey) {
    const sep = path.includes('?') ? '&' : '?'
    const pro = await fetchJson(`https://api.blockscout.com/${chainId}/api/v2${path}${sep}apikey=${encodeURIComponent(blockscoutApiKey)}`, signal)
      .catch((e) => { if (signal?.aborted) throw e; return undefined })
    if (pro !== undefined) return pro
  }
  return fetchJson(`https://${BLOCKSCOUT_HOSTS[chainId]}/api/v2${path}`, signal)
}

export async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  if (res.status === 404) return undefined
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`)
  return res.json()
}

const addresses = (values: unknown[]): Address[] =>
  values.filter((v): v is string => typeof v === 'string' && isAddress(v) && v !== zeroAddress).map((v) => getAddress(v))

/** A contract name from a third party: text only, no control characters, bounded length. */
export const cleanName = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  // eslint-disable-next-line no-control-regex
  const name = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80)
  return name || undefined
}

const asAbi = (value: unknown): Abi | undefined => (Array.isArray(value) && value.length > 0 ? (value as Abi) : undefined)

export const fromSourcify: ScanFetcher = async (chainId, address, signal) => {
  const body = await fetchJson(`https://sourcify.dev/server/v2/contract/${chainId}/${address}?fields=abi,proxyResolution,compilation`, signal) as {
    abi?: unknown
    compilation?: { name?: unknown }
    proxyResolution?: { isProxy?: boolean; implementations?: { address?: unknown; name?: unknown }[] }
  } | undefined
  const abi = asAbi(body?.abi)
  if (!abi) return undefined
  const impls = body?.proxyResolution?.isProxy ? body.proxyResolution.implementations ?? [] : []
  return { abi, implementations: addresses(impls.map((i) => i.address)), name: cleanName(body?.compilation?.name), implementationName: cleanName(impls[0]?.name) }
}

export const fromBlockscout: ScanFetcher = async (chainId, address, signal) => {
  const host = BLOCKSCOUT_HOSTS[chainId]
  if (!host) return undefined
  const body = await blockscoutJson(chainId, `/smart-contracts/${address}`, signal) as {
    abi?: unknown
    name?: unknown
    implementations?: { address?: unknown; address_hash?: unknown; name?: unknown }[]
  } | undefined
  const abi = asAbi(body?.abi)
  if (!abi) return undefined
  const impls = body?.implementations ?? []
  return { abi, implementations: addresses(impls.map((i) => i.address_hash ?? i.address)), name: cleanName(body?.name), implementationName: cleanName(impls[0]?.name) }
}

/** Etherscan API V2 (one key for every chain it covers). Skipped without `VITE_ETHERSCAN_API_KEY`. */
export function etherscanFetcher(apiKey: string): ScanFetcher {
  return async (chainId, address, signal) => {
    if (!apiKey) return undefined
    const url = `https://api.etherscan.io/v2/api?chainid=${chainId}&module=contract&action=getsourcecode&address=${address}&apikey=${encodeURIComponent(apiKey)}`
    const body = await fetchJson(url, signal) as { status?: string; result?: unknown } | undefined
    // status "0" is a rate limit, a bad key or an unsupported chain: transient or config, not "unverified".
    if (body?.status !== '1') throw new Error(`Etherscan: ${typeof body?.result === 'string' ? body.result : 'request failed'}`)
    const entry = (body.result as { ABI?: string; Implementation?: string; ContractName?: string }[] | undefined)?.[0]
    if (!entry?.ABI || !entry.ABI.startsWith('[')) return undefined
    try {
      const abi = asAbi(JSON.parse(entry.ABI))
      return abi ? { abi, implementations: addresses([entry.Implementation]), name: cleanName(entry.ContractName) } : undefined
    } catch {
      return undefined
    }
  }
}

export const fromEtherscan: ScanFetcher = etherscanFetcher(etherscanApiKey)

/** Explorer sources in the order they are tried. */
export const SCAN_SOURCES: readonly { name: AbiSource; fetch: ScanFetcher }[] = [
  { name: 'sourcify', fetch: fromSourcify },
  { name: 'blockscout', fetch: fromBlockscout },
  { name: 'etherscan', fetch: fromEtherscan },
]
