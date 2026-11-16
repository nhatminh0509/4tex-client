import { getAddress, isAddress, size, type Abi, type Address, type Hex } from 'viem'
import { loadAbiRecord } from '../lib/abi-store'
import type { AbiSource } from './abi-sources'
import { builtinAbi, COMMON_ABI } from './builtin-abis'
import { abiFromSignatures, decodeCall, type Decoded } from './decode'
import type { DecodedParam } from './params'
import type { ResolvedAbi } from './resolve-abi'

/** The contract a `bytes` value is most likely sent to: one address, or one per element for `bytes[]`. */
export type Hint = Address | readonly (Address | undefined)[] | undefined

// Parameter names that usually hold the contract a payload is sent to (leading/trailing underscores, as in
// `targets_`, are ignored).
const TARGET_NAME = /^(target|targets|to|callee|callees|dest|destination|destinations|contract|contracts|addr|address|account)$/i
const bareName = (name: string) => name.replace(/^_+|_+$/g, '')

const asAddress = (v: unknown): Address | undefined => (typeof v === 'string' && isAddress(v, { strict: false }) ? getAddress(v.toLowerCase()) : undefined)

/**
 * For each parameter, the contract its `bytes` payload is most likely sent to, taken from its siblings:
 * an `address` next to a `bytes`, or an `address[]` next to a `bytes[]` (matched by position). A sibling is
 * used when its name says it is a target, or when it is the only one of its type. Other parameters get none.
 */
export function siblingHints(params: readonly DecodedParam[]): Hint[] {
  const pick = (type: string) => {
    const same = params.filter((p) => p.type === type)
    return same.find((p) => TARGET_NAME.test(bareName(p.name))) ?? (same.length === 1 ? same[0] : undefined)
  }
  const single = asAddress(pick('address')?.value)
  const list = pick('address[]')?.value
  return params.map((p) => {
    if (p.type === 'bytes') return single
    if (p.type === 'bytes[]') return Array.isArray(list) ? list.map(asAddress) : single
    return undefined
  })
}

export type NestedContext = {
  chainId: number
  /** ABIs resolved for the contracts this transaction touched. */
  contracts: Record<Address, ResolvedAbi>
  /** Every ABI the user saved, merged (see `libraryAbi`). */
  library: Abi
  /** The name of the library ABI a selector was found in. */
  libraryName?: (selector: Hex) => string | undefined
}

/** A decoding labelled with the name of the ABI of yours that produced it. */
export const withAbiName = (d: Decoded, abiName: string | undefined): Decoded => (abiName ? { ...d, abiName } : d)

/** The ABI known for one address without any network call: resolved for this tx, saved by the user, or shipped. */
export function knownAbi(ctx: NestedContext, address: Address): { abi: Abi; source: AbiSource; abiName?: string } | undefined {
  const resolved = ctx.contracts[address]
  if (resolved?.abi && resolved.source) return { abi: resolved.abi, source: resolved.source, abiName: resolved.abiName }
  const user = loadAbiRecord(ctx.chainId, address)
  if (user?.abi) return { abi: user.abi, source: 'user', abiName: user.name }
  const builtin = builtinAbi(ctx.chainId, address)
  return builtin ? { abi: builtin, source: 'built-in' } : undefined
}

/**
 * Decodes a `bytes` value as calldata, picking the function by its 4-byte selector. With the target's ABI
 * (`hint`) a decode that fits is accepted; without one, the value is matched against every ABI known for
 * this transaction, the common ERC20/Uniswap ABI and the saved library, and must re-encode to exactly the
 * same bytes, so ordinary bytes that merely start like a selector are not shown as calls.
 */
export function decodeNestedCall(data: Hex, ctx: NestedContext, hint?: Address): Decoded | undefined {
  if (size(data) < 4) return undefined
  if (hint) {
    const own = knownAbi(ctx, hint)
    const decoded = own && decodeCall(own.abi, data, own.source)
    if (decoded) return withAbiName(decoded, own.abiName)
  }
  for (const r of Object.values(ctx.contracts)) {
    const decoded = r.abi && r.source ? decodeCall(r.abi, data, r.source, { exact: true }) : undefined
    if (decoded) return withAbiName(decoded, r.abiName)
  }
  const common = decodeCall(COMMON_ABI, data, 'built-in', { exact: true })
  if (common) return common
  const matched = ctx.library.length ? decodeCall(ctx.library, data, 'library', { exact: true }) : undefined
  return matched ? withAbiName(matched, ctx.libraryName?.(matched.selector)) : undefined
}

/** ABI-encoded calldata is a 4-byte selector followed by whole 32-byte words, which bytes of other kinds rarely are. */
export function looksLikeCalldata(data: Hex): boolean {
  const n = size(data)
  return n >= 4 && (n - 4) % 32 === 0
}

/**
 * Decodes calldata with function signatures from a public signature database. Several signatures can share
 * a selector, and a short one such as `mintPro(uint256)` would "decode" long calldata by ignoring the rest,
 * so only a signature that re-encodes to exactly the same bytes is accepted.
 */
export function guessNestedCall(data: Hex, signatures: readonly string[]): Decoded | undefined {
  return decodeCall(abiFromSignatures(signatures, 'function'), data, 'guessed', { exact: true })
}
