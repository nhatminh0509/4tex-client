import { isHex, keccak256, ripemd160, sha256, stringToHex, toEventSelector, toFunctionSelector, toFunctionSignature, type Hex } from 'viem'

/** How the hash tool reads its input: as UTF-8 text, or as 0x hex bytes. */
export type HashInputKind = 'text' | 'hex'

/** The bytes the input stands for, or why it cannot be read as `kind`. */
export function hashInputBytes(input: string, kind: HashInputKind): { bytes?: Hex; error?: string } {
  if (kind === 'text') return { bytes: stringToHex(input) }
  const text = input.trim()
  const hex = text.startsWith('0x') || text.startsWith('0X') ? `0x${text.slice(2)}` : `0x${text}`
  if (!isHex(hex)) return { error: 'Not hex: use 0-9 and a-f only.' }
  if (hex.length % 2 !== 0) return { error: 'Hex must have an even number of digits.' }
  return { bytes: hex.toLowerCase() as Hex }
}

/** The common hashes of some bytes. */
export function hashesOf(bytes: Hex): { keccak256: Hex; sha256: Hex; ripemd160: Hex } {
  return { keccak256: keccak256(bytes), sha256: sha256(bytes), ripemd160: ripemd160(bytes) }
}

/**
 * The canonical signature of a function, event or error typed in Solidity or as `name(types)`, with its 4-byte
 * selector and its 32-byte topic (the hash an event is logged under). Undefined when the text is not a signature.
 */
export function signatureOf(input: string): { signature: string; selector: Hex; topic: Hex } | undefined {
  const text = input.trim()
  if (!/^[A-Za-z_$][\w$ ]*\(.*\)[\w\s]*;?$/s.test(text)) return undefined
  try {
    const signature = toFunctionSignature(text.replace(/;$/, ''))
    return { signature, selector: toFunctionSelector(signature), topic: toEventSelector(signature) }
  } catch {
    return undefined
  }
}
