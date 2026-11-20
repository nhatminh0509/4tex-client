import { getAddress, isAddress, parseAbi, zeroAddress, type Address, type Hex } from 'viem'
import { BLOCKSCOUT_HOSTS, cleanName, fetchJson, blockscoutJson } from './abi-sources'

// One NFT as a block explorer shows it: what standard it follows, who owns it, its metadata (name, description,
// image, traits) and where that metadata is kept, who created the contract, and the token's transfers (from an explorer's index: event logs are never scanned over
// the RPC, which is too heavy for it).

export const nftAbi = parseAbi([
  'function supportsInterface(bytes4 interfaceId) view returns (bool)',
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function tokenURI(uint256 tokenId) view returns (string)',
  'function uri(uint256 id) view returns (string)',
])

const ERC721_ID = '0x80ac58cd'
const ERC1155_ID = '0xd9b67a26'

export type NftStandard = 'ERC-721' | 'ERC-1155'
export type NftAttribute = { trait: string; value: string }
export type NftMetadata = { name?: string; description?: string; image?: string; externalUrl?: string; attributes: NftAttribute[] }

export type NftInfo = {
  standard?: NftStandard
  /** The collection's name and symbol. */
  name?: string
  symbol?: string
  /** ERC-721 only: an ERC-1155 token can have many owners. */
  owner?: Address
  /** The metadata URI as the contract gives it (ERC-1155 `{id}` already filled in). */
  uri?: string
}

/** ERC-1155 metadata URIs carry `{id}`: the token id as 64 lowercase hex digits. */
export const erc1155Uri = (template: string, id: bigint) => template.replaceAll('{id}', id.toString(16).padStart(64, '0'))

/** A URI the browser can load: IPFS and Arweave go through a public gateway; `data:` and HTTP(S) stay as they are. */
export function gatewayUrl(uri: string): string {
  if (uri.startsWith('ipfs://')) return `https://ipfs.io/ipfs/${uri.slice(7).replace(/^ipfs\//, '')}`
  if (uri.startsWith('ar://')) return `https://arweave.net/${uri.slice(5)}`
  return uri
}

/** Where the metadata is kept, as a block explorer classifies it. */
export function uriStorage(uri: string): string {
  if (/^data:[^,]*;base64,/i.test(uri)) return 'On-Chain (Base64)'
  if (uri.startsWith('data:')) return 'On-Chain'
  if (uri.startsWith('ipfs://') || uri.includes('/ipfs/')) return 'IPFS'
  if (uri.startsWith('ar://') || uri.includes('arweave.net')) return 'Arweave'
  return 'Off-Chain'
}

/** The text a `data:` URI holds, base64 or percent-encoded. */
export function dataUriText(uri: string): string {
  const comma = uri.indexOf(',')
  const head = uri.slice(0, comma)
  const body = uri.slice(comma + 1)
  if (/;base64$/i.test(head)) {
    const bytes = Uint8Array.from(atob(body), (c) => c.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  }
  return decodeURIComponent(body)
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/** The fields a metadata JSON may have, read leniently: missing or malformed fields are left out. */
export function parseMetadata(json: unknown): NftMetadata {
  const m = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>
  // `image_data` is raw SVG in some collections; it is shown as an image, never inserted as markup.
  const svg = text(m.image_data)
  const image = text(m.image) ?? text(m.image_url) ?? (svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : undefined)
  const attributes = Array.isArray(m.attributes)
    ? m.attributes.flatMap((a) => {
      if (!a || typeof a !== 'object') return []
      const { trait_type: trait, value } = a as Record<string, unknown>
      if (value === undefined || value === null || typeof value === 'object') return []
      return [{ trait: text(trait) ?? 'Property', value: String(value) }]
    })
    : []
  return { name: text(m.name), description: text(m.description), image: image ? gatewayUrl(image) : undefined, externalUrl: text(m.external_url), attributes }
}

/** The metadata behind a URI: decoded in place for a `data:` URI, else fetched (through a gateway for IPFS). */
export async function readMetadata(uri: string, signal?: AbortSignal): Promise<NftMetadata> {
  if (uri.startsWith('data:')) return parseMetadata(JSON.parse(dataUriText(uri)))
  const body = await fetchJson(gatewayUrl(uri), signal)
  if (body === undefined) throw new Error('The metadata URI was not found (404).')
  return parseMetadata(body)
}

/** The subset of a viem public client used to read an NFT. */
export type NftClient = {
  multicall(args: { contracts: { address: Address; abi: typeof nftAbi; functionName: string; args?: readonly unknown[] }[]; allowFailure: true }): Promise<{ status: 'success' | 'failure'; result?: unknown }[]>
}

/** Reads the standard, collection name and symbol, owner and metadata URI in one multicall. */
export async function readNft(client: NftClient, contract: Address, id: bigint): Promise<NftInfo> {
  const contracts = [
    { address: contract, abi: nftAbi, functionName: 'supportsInterface', args: [ERC721_ID] },
    { address: contract, abi: nftAbi, functionName: 'supportsInterface', args: [ERC1155_ID] },
    { address: contract, abi: nftAbi, functionName: 'name' },
    { address: contract, abi: nftAbi, functionName: 'symbol' },
    { address: contract, abi: nftAbi, functionName: 'ownerOf', args: [id] },
    { address: contract, abi: nftAbi, functionName: 'tokenURI', args: [id] },
    { address: contract, abi: nftAbi, functionName: 'uri', args: [id] },
  ]
  const r = await client.multicall({ contracts, allowFailure: true })
  const ok = (i: number) => (r[i]?.status === 'success' ? r[i].result : undefined)
  const owner = ok(4)
  const tokenUri = text(ok(5))
  const uri1155 = text(ok(6))
  // Some ERC-721 contracts do not answer supportsInterface; ownerOf and tokenURI tell them apart all the same.
  const standard: NftStandard | undefined = ok(0) === true || (owner && tokenUri) ? 'ERC-721' : ok(1) === true || uri1155 ? 'ERC-1155' : undefined
  return {
    standard,
    name: cleanName(ok(2)),
    symbol: cleanName(ok(3)),
    owner: standard === 'ERC-721' && typeof owner === 'string' && isAddress(owner) ? getAddress(owner) : undefined,
    uri: standard === 'ERC-1155' ? (uri1155 ? erc1155Uri(uri1155, id) : undefined) : tokenUri,
  }
}

/** One movement of the token: its transaction, when, from whom to whom, and how many (ERC-1155). */
export type NftActivity = {
  txHash: Hex
  block?: bigint
  /** Unix seconds. */
  timestamp?: number
  action: 'Mint' | 'Burn' | 'Transfer'
  from: Address
  to: Address
  amount?: bigint
}

export const actionOf = (from: Address, to: Address): NftActivity['action'] =>
  from.toLowerCase() === zeroAddress ? 'Mint' : to.toLowerCase() === zeroAddress ? 'Burn' : 'Transfer'

const hashOf = (v: unknown) => (v && typeof v === 'object' && typeof (v as { hash?: unknown }).hash === 'string' ? (v as { hash: string }).hash : undefined)

/** Blockscout's transfers of one token id, newest first. Undefined when the chain has no Blockscout. */
export async function blockscoutNftActivity(chainId: number, contract: Address, id: bigint, signal?: AbortSignal): Promise<NftActivity[] | undefined> {
  const host = BLOCKSCOUT_HOSTS[chainId]
  if (!host) return undefined
  const body = await blockscoutJson(chainId, `/tokens/${contract}/instances/${id}/transfers`, signal) as { items?: unknown[] } | undefined
  if (!body) return []
  return (body.items ?? []).flatMap((raw) => {
    const t = raw as Record<string, unknown>
    const from = hashOf(t.from)
    const to = hashOf(t.to)
    const tx = text(t.transaction_hash) ?? text(t.tx_hash)
    if (!from || !to || !tx || !isAddress(from) || !isAddress(to)) return []
    const total = t.total && typeof t.total === 'object' ? (t.total as Record<string, unknown>).value : undefined
    const time = text(t.timestamp)
    return [{
      txHash: tx as Hex,
      block: typeof t.block_number === 'number' ? BigInt(t.block_number) : undefined,
      timestamp: time ? Math.floor(Date.parse(time) / 1000) : undefined,
      action: actionOf(getAddress(from), getAddress(to)),
      from: getAddress(from),
      to: getAddress(to),
      amount: typeof total === 'string' && /^\d+$/.test(total) ? BigInt(total) : undefined,
    }]
  })
}
