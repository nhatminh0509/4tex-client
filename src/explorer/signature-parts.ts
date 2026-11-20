import {
  compactSignatureToSignature, isHex, parseCompactSignature, parseSignature, serializeCompactSignature, serializeSignature,
  signatureToCompactSignature, size, type Hex,
} from 'viem'

/** The parts of an ECDSA signature: r, s, v (27 or 28), y parity, and both the 65-byte and 64-byte (EIP-2098) forms. */
export type SignatureParts = { r: Hex; s: Hex; v: number; yParity: number; signature: Hex; compact: Hex }

/** Splits a 65-byte signature, or a 64-byte compact one (EIP-2098), into its parts. Throws on anything else. */
export function signatureParts(text: string): SignatureParts {
  const value = text.trim()
  if (!isHex(value)) throw new Error('Expected 0x hex.')
  const bytes = size(value)
  if (bytes !== 65 && bytes !== 64) throw new Error(`A signature is 65 bytes, or 64 in compact form; this is ${bytes}.`)
  const sig = bytes === 65 ? parseSignature(value) : compactSignatureToSignature(parseCompactSignature(value))
  const yParity = sig.yParity ?? (sig.v === 28n ? 1 : 0)
  return {
    r: sig.r,
    s: sig.s,
    v: 27 + yParity,
    yParity,
    signature: serializeSignature({ r: sig.r, s: sig.s, yParity }),
    compact: serializeCompactSignature(signatureToCompactSignature({ r: sig.r, s: sig.s, yParity })),
  }
}
