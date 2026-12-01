import { bytesToHex, hexToBigInt, hexToBytes, isHex, numberToHex, size, stringToHex, type Hex } from 'viem'

/** How the hex tool reads its input. */
export type HexInputKind = 'hex' | 'decimal' | 'text' | 'bytes'

export const HEX_INPUT_KINDS: readonly { id: HexInputKind; label: string }[] = [
  { id: 'hex', label: 'Hex' },
  { id: 'decimal', label: 'Number' },
  { id: 'text', label: 'Text (UTF-8)' },
  { id: 'bytes', label: 'Byte array' },
]

/** The bytes the input stands for, or why it cannot be read as `kind`. */
export function hexInputBytes(input: string, kind: HexInputKind): { hex?: Hex; error?: string } {
  if (kind === 'text') return { hex: stringToHex(input) }
  const text = input.trim()
  if (!text) return {}
  if (kind === 'hex') {
    const hex = /^0x/i.test(text) ? `0x${text.slice(2)}` : `0x${text}`
    if (!isHex(hex)) return { error: 'Not hex: use 0-9 and a-f only.' }
    return { hex: (hex.length % 2 === 0 ? hex : `0x0${hex.slice(2)}`).toLowerCase() as Hex }
  }
  if (kind === 'decimal') {
    const digits = text.replace(/[_,\s]/g, '')
    if (!/^\d+$/.test(digits)) return { error: 'Not a whole number: use digits only.' }
    const hex = numberToHex(BigInt(digits))
    return { hex: hex.length % 2 === 0 ? hex : `0x0${hex.slice(2)}` }
  }
  const parts = text.replace(/^\[|\]$/g, '').split(/[\s,]+/).filter(Boolean)
  const values = parts.map(Number)
  if (values.some((n, i) => !/^(0x[0-9a-f]{1,2}|\d{1,3})$/i.test(parts[i]) || n > 255)) return { error: 'A byte array lists numbers from 0 to 255.' }
  return { hex: bytesToHex(Uint8Array.from(values)) }
}

/** The part of `hex` from byte `start` (negative counts from the end), `length` bytes long or to the end. */
export function sliceBytes(hex: Hex, start: number, length?: number): Hex {
  const bytes = hexToBytes(hex)
  const from = start < 0 ? Math.max(0, bytes.length + start) : Math.min(start, bytes.length)
  return bytesToHex(bytes.slice(from, length === undefined ? undefined : from + length))
}

/** `hex` padded with zeros to `bytes` bytes, on the left as numbers are or the right as strings are. Throws when longer. */
export function padBytes(hex: Hex, bytes: number, side: 'left' | 'right'): Hex {
  const digits = hex.slice(2)
  if (digits.length > bytes * 2) throw new Error(`The value is ${digits.length / 2} bytes, longer than ${bytes}.`)
  return `0x${side === 'left' ? digits.padStart(bytes * 2, '0') : digits.padEnd(bytes * 2, '0')}`
}

/** The UTF-8 text of some bytes, or undefined when they are not valid UTF-8. */
export function utf8Of(hex: Hex): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(hexToBytes(hex))
  } catch {
    return undefined
  }
}

/** Every way the tool writes some bytes. */
export function hexViews(hex: Hex): { hex: Hex; decimal: string; text?: string; bytes: string; size: number; bytes32?: Hex } {
  const n = size(hex)
  return {
    hex,
    decimal: n === 0 ? '0' : hexToBigInt(hex).toString(),
    text: utf8Of(hex),
    bytes: `[${Array.from(hexToBytes(hex)).join(', ')}]`,
    size: n,
    bytes32: n <= 32 ? padBytes(hex, 32, 'right') : undefined,
  }
}
