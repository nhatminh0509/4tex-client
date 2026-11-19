import type { Address, Hex } from 'viem'
import type { DecodedFrame } from './trace'
import type { NftTransfer, TokenTransfer } from './transfers'

// The money flow of one transaction: every movement of ETH (a call that carries value), of ERC-20 tokens (a
// Transfer log) and of NFTs (ERC-721 and ERC-1155 transfers), in the order they happened. The call tree gives the order; each Transfer log is placed at the call
// that emitted it, found from that call's arguments.

/**
 * One movement. `token` is undefined for native ETH. An NFT has its `tokenId`, and `value` is how many of it moved
 * (1 for ERC-721).
 */
export type Move = { token?: Address; from: Address; to: Address; value: bigint; kind?: 'wrap' | 'unwrap'; tokenId?: bigint }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Whether a frame moves ETH. A DELEGATECALL shows the value of the call that made it but moves nothing (the code
 * runs in the caller's context), and a STATICCALL moves nothing either: only CALL, CREATE and SELFDESTRUCT do.
 */
export const movesEth = (f: DecodedFrame): f is DecodedFrame & { to: Address } =>
  f.value > 0n && Boolean(f.to) && ['CALL', 'CREATE', 'CREATE2', 'SELFDESTRUCT'].includes(f.type.toUpperCase())

const TRANSFER = '0xa9059cbb'
const TRANSFER_FROM = '0x23b872dd'
const SAFE_TRANSFER_FROM = '0x42842e0e'
const SAFE_TRANSFER_FROM_DATA = '0xb88d4fde'
const SAFE_TRANSFER_1155 = '0xf242432a'
const DEPOSIT = '0xd0e30db0'
const WITHDRAW = '0x2e1a7d4d'

/** The `n`th 32-byte argument word of a call, as an address (lowercase) and as a number. */
const wordOf = (input: Hex, n: number) => input.slice(10 + n * 64, 10 + (n + 1) * 64)
const addressAt = (input: Hex, n: number) => `0x${wordOf(input, n).slice(24)}`.toLowerCase()
const uintAt = (input: Hex, n: number) => BigInt(`0x${wordOf(input, n) || '0'}`)

/** Whether a call is the NFT transfer that emitted this log: transferFrom or safeTransferFrom of the same token id. */
function emittedNft(f: DecodedFrame, t: NftTransfer): boolean {
  if (!f.to || !same(f.to, t.token)) return false
  const selector = f.input.slice(0, 10).toLowerCase()
  if (![TRANSFER_FROM, SAFE_TRANSFER_FROM, SAFE_TRANSFER_FROM_DATA, SAFE_TRANSFER_1155].includes(selector) || f.input.length < 202) return false
  return addressAt(f.input, 0) === t.from.toLowerCase() && addressAt(f.input, 1) === t.to.toLowerCase() && uintAt(f.input, 2) === t.tokenId
}

/** Whether a call is the transfer that emitted this Transfer log: the same parties and amount. */
function emitted(f: DecodedFrame, t: TokenTransfer): boolean {
  const selector = f.input.slice(0, 10).toLowerCase()
  // Wrapping: a deposit() (or a plain ETH payment) into the token by the address credited, for the same amount.
  if (t.kind === 'wrap') {
    return f.to !== undefined && same(f.to, t.token) && same(f.from, t.to) && f.value === t.value && (selector === DEPOSIT || f.input === '0x')
  }
  // Unwrapping: withdraw(amount) on the token by the address debited.
  if (t.kind === 'unwrap') {
    return f.to !== undefined && same(f.to, t.token) && same(f.from, t.from) && selector === WITHDRAW && f.input.length >= 74 && uintAt(f.input, 0) === t.value
  }
  if (selector === TRANSFER && f.input.length >= 138) {
    return same(f.from, t.from) && addressAt(f.input, 0) === t.to.toLowerCase() && uintAt(f.input, 1) === t.value
  }
  if (selector === TRANSFER_FROM && f.input.length >= 202) {
    return addressAt(f.input, 0) === t.from.toLowerCase() && addressAt(f.input, 1) === t.to.toLowerCase() && uintAt(f.input, 2) === t.value
  }
  return false
}

/** The call tree in call order (a call before the calls it makes). `live` is false for a call that reverted, or sits under one. */
function callOrder(root: DecodedFrame): { f: DecodedFrame; live: boolean }[] {
  const out: { f: DecodedFrame; live: boolean }[] = []
  const walk = (f: DecodedFrame, live: boolean) => {
    const alive = live && !f.error
    out.push({ f, live: alive })
    f.calls.forEach((c) => walk(c, alive))
  }
  walk(root, true)
  return out
}

/**
 * The movements in the order they happened. An ETH movement is placed at its call. A Transfer log is placed at the
 * call that emitted it: the token's own transfer call with the same parties and amount, else the first call into
 * that token (a mint or burn). Within one call, a transfer comes after the call begins. Without a trace there is no
 * call order, so the token and NFT transfers come in log order.
 */
export function buildMoves(root: DecodedFrame | undefined, transfers: TokenTransfer[], nfts: NftTransfer[] = []): Move[] {
  const nftMove = (t: NftTransfer): Move => ({ token: t.token, from: t.from, to: t.to, value: t.amount, tokenId: t.tokenId })
  const tokenMove = (t: TokenTransfer): Move => ({ token: t.token, from: t.from, to: t.to, value: t.value, kind: t.kind })
  if (!root) {
    return [
      ...transfers.map((t) => ({ logIndex: t.logIndex, move: tokenMove(t) })),
      ...nfts.map((t) => ({ logIndex: t.logIndex, move: nftMove(t) })),
    ].sort((a, b) => a.logIndex - b.logIndex).map((e) => e.move)
  }
  const calls = callOrder(root)
  const events: { key: [number, number, number]; move: Move }[] = []
  calls.forEach(({ f, live }, i) => {
    if (live && movesEth(f)) events.push({ key: [i, 0, 0], move: { token: undefined, from: f.from, to: f.to, value: f.value } })
  })
  const callOf = (token: Address, match: (f: DecodedFrame) => boolean) => {
    let at = calls.findIndex(({ f, live }) => live && match(f))
    if (at < 0) at = calls.findIndex(({ f, live }) => live && f.to !== undefined && same(f.to, token))
    return at < 0 ? calls.length : at
  }
  for (const t of transfers) events.push({ key: [callOf(t.token, (f) => emitted(f, t)), 1, t.logIndex], move: tokenMove(t) })
  for (const t of nfts) events.push({ key: [callOf(t.token, (f) => emittedNft(f, t)), 1, t.logIndex], move: nftMove(t) })
  return events
    .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2])
    .map((e) => e.move)
}

/** What one address gained (positive) or lost (negative) per asset. Key: the token, 'native', or an NFT's `assetKey`. */
export type NetByAsset = Map<string, bigint>

/** The key of a move's asset in a `NetByAsset`: 'native', the token (lowercase), or `token#id` for an NFT. */
export const assetKey = (m: Pick<Move, 'token' | 'tokenId'>) =>
  !m.token ? 'native' : m.tokenId !== undefined ? `${m.token.toLowerCase()}#${m.tokenId}` : m.token.toLowerCase()

/** The token and NFT id behind an asset key. */
export function parseAssetKey(key: string): { token?: Address; tokenId?: bigint } {
  if (key === 'native') return {}
  const [token, id] = key.split('#')
  return { token: token as Address, tokenId: id !== undefined ? BigInt(id) : undefined }
}

/**
 * The net flow of every address that moved an asset, the transaction's sender first. An address whose every
 * asset nets to zero is left out, except the sender.
 */
export function netByAddress(moves: readonly Move[], sender: Address): { address: Address; net: NetByAsset }[] {
  const byAddress = new Map<string, { address: Address; net: NetByAsset }>()
  const entry = (address: Address) => {
    const key = address.toLowerCase()
    let e = byAddress.get(key)
    if (!e) {
      e = { address, net: new Map() }
      byAddress.set(key, e)
    }
    return e
  }
  for (const m of moves) {
    const asset = assetKey(m)
    for (const [address, delta] of [[m.from, -m.value], [m.to, m.value]] as const) {
      const e = entry(address)
      e.net.set(asset, (e.net.get(asset) ?? 0n) + delta)
    }
  }
  const rows = [...byAddress.values()]
    .map((r) => ({ address: r.address, net: new Map([...r.net].filter(([, v]) => v !== 0n)) }))
    .filter((r) => r.net.size > 0 || same(r.address, sender))
  const isSender = (r: { address: Address }) => same(r.address, sender)
  return rows.sort((a, b) => Number(isSender(b)) - Number(isSender(a)))
}

/**
 * The swap, when an address gave one asset and got another: the asset it spent and the one it got. Undefined when
 * the net flow does not have exactly one of each (no swap, or more than two assets moved).
 */
export function swapOf(net: NetByAsset): { spent: string; received: string } | undefined {
  const spent = [...net].filter(([, v]) => v < 0n).map(([k]) => k)
  const received = [...net].filter(([, v]) => v > 0n).map(([k]) => k)
  return spent.length === 1 && received.length === 1 ? { spent: spent[0], received: received[0] } : undefined
}
