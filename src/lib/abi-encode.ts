import { decodeAbiParameters, encodeAbiParameters, encodePacked, isHex, parseAbiParameters, type AbiParameter, type Hex } from 'viem'
import { argTexts, parseArgs } from '../explorer/abi-args'

/**
 * The parameters of a type list such as `uint256 amount, address[]` or `(address,uint24) key`. A list wrapped in one
 * pair of brackets, `(uint256,bool)`, is read as its contents. Throws when the text is not a valid list.
 */
export function parseTypeList(text: string): readonly AbiParameter[] {
  let list = text.trim()
  if (list.startsWith('(') && list.endsWith(')') && closesAtEnd(list)) list = list.slice(1, -1).trim()
  if (!list) return []
  return parseAbiParameters(list)
}

/** Whether the bracket that opens the text is the one that closes it, so the pair wraps the whole list. */
function closesAtEnd(text: string): boolean {
  let depth = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth++
    if (text[i] === ')') depth--
    if (depth === 0) return i === text.length - 1
  }
  return false
}

/** The canonical type of a parameter, with tuples written out: `(address,uint24)[]`. */
export function typeOf(param: AbiParameter): string {
  if (!param.type.startsWith('tuple')) return param.type
  const components = 'components' in param ? (param.components as readonly AbiParameter[]) : []
  return `(${components.map(typeOf).join(',')})${param.type.slice('tuple'.length)}`
}

/** The short message of an error, as viem's errors carry one. */
export const messageOf = (e: unknown) => (e instanceof Error ? (e as { shortMessage?: string }).shortMessage ?? e.message : String(e))

/**
 * The values typed for the parameters, ABI-encoded both ways: `abi.encode` and `abi.encodePacked`. Packed encoding
 * has no tuples, so it fails on its own while the standard encoding still shows. Throws when a value is invalid.
 */
export function encodeValues(params: readonly AbiParameter[], texts: readonly string[]): { encoded: Hex; packed?: Hex; packedError?: string } {
  const values = parseArgs(params, texts)
  const encoded = encodeAbiParameters(params, values)
  if (params.some((p) => p.type.startsWith('tuple'))) return { encoded, packedError: 'abi.encodePacked does not take tuples.' }
  try {
    return { encoded, packed: encodePacked(params.map((p) => p.type), values) }
  } catch (e) {
    return { encoded, packedError: messageOf(e) }
  }
}

/** The values ABI-encoded in `data` for the parameters, written the way the encode tab reads them. Throws on bad data. */
export function decodeValues(params: readonly AbiParameter[], data: string): string[] {
  const hex = data.trim()
  if (!isHex(hex)) throw new Error('Data must be 0x hex.')
  return argTexts(params, decodeAbiParameters(params, hex))
}
