import type { Address, Hex } from 'viem'
import type { DecodedFrame } from './trace'
import type { TokenTransfer } from './transfers'

// The money flow of one transaction: every movement of ETH (a call that carries value) and of ERC-20 tokens (a
// Transfer log), in the order they happened. The call tree gives the order; each Transfer log is placed at the call
// that emitted it, found from that call's arguments.

/** One movement. `token` is undefined for native ETH. */
export type Move = { token?: Address; from: Address; to: Address; value: bigint }

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Whether a frame moves ETH. A DELEGATECALL shows the value of the call that made it but moves nothing (the code
 * runs in the caller's context), and a STATICCALL moves nothing either: only CALL, CREATE and SELFDESTRUCT do.
 */
export const movesEth = (f: DecodedFrame): f is DecodedFrame & { to: Address } =>
  f.value > 0n && Boolean(f.to) && ['CALL', 'CREATE', 'CREATE2', 'SELFDESTRUCT'].includes(f.type.toUpperCase())

const TRANSFER = '0xa9059cbb'
const TRANSFER_FROM = '0x23b872dd'

/** The `n`th 32-byte argument word of a call, as an address (lowercase) and as a number. */
const wordOf = (input: Hex, n: number) => input.slice(10 + n * 64, 10 + (n + 1) * 64)
const addressAt = (input: Hex, n: number) => `0x${wordOf(input, n).slice(24)}`.toLowerCase()
const uintAt = (input: Hex, n: number) => BigInt(`0x${wordOf(input, n) || '0'}`)

/** Whether a call is the transfer that emitted this Transfer log: the same parties and amount. */
function emitted(f: DecodedFrame, t: TokenTransfer): boolean {
  const selector = f.input.slice(0, 10).toLowerCase()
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
 * call order, so the token transfers come in log order.
 */
export function buildMoves(root: DecodedFrame | undefined, transfers: TokenTransfer[]): Move[] {
  if (!root) {
    return [...transfers].sort((a, b) => a.logIndex - b.logIndex).map((t) => ({ token: t.token, from: t.from, to: t.to, value: t.value }))
  }
  const calls = callOrder(root)
  const events: { key: [number, number, number]; move: Move }[] = []
  calls.forEach(({ f, live }, i) => {
    if (live && movesEth(f)) events.push({ key: [i, 0, 0], move: { token: undefined, from: f.from, to: f.to, value: f.value } })
  })
  for (const t of transfers) {
    let at = calls.findIndex(({ f, live }) => live && emitted(f, t))
    if (at < 0) at = calls.findIndex(({ f, live }) => live && f.to !== undefined && same(f.to, t.token))
    if (at < 0) at = calls.length
    events.push({ key: [at, 1, t.logIndex], move: { token: t.token, from: t.from, to: t.to, value: t.value } })
  }
  return events
    .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2])
    .map((e) => e.move)
}

/** What one address gained (positive) or lost (negative) per asset. Key: the token, or 'native'. */
export type NetByAsset = Map<string, bigint>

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
    const asset = m.token ? m.token.toLowerCase() : 'native'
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
