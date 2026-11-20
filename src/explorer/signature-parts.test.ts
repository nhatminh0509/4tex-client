import { describe, expect, it } from 'vitest'
import { privateKeyToAccount } from 'viem/accounts'
import { signatureParts } from './signature-parts'

// The first anvil test key; never holds real funds.
const account = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80')

describe('signatureParts', () => {
  it('splits a signature and reads its compact form back the same', async () => {
    const signature = await account.signMessage({ message: 'hello' })
    const parts = signatureParts(signature)
    expect(parts.signature).toBe(signature)
    expect(parts.r).toBe(`0x${signature.slice(2, 66)}`)
    expect(parts.s).toBe(`0x${signature.slice(66, 130)}`)
    expect(parts.v).toBe(Number.parseInt(signature.slice(130), 16))
    expect(parts.yParity).toBe(parts.v - 27)
    expect(parts.compact).toHaveLength(2 + 128)
    expect(signatureParts(parts.compact)).toEqual(parts)
  })

  it('rejects anything but 64 or 65 bytes', () => {
    expect(() => signatureParts(`0x${'11'.repeat(63)}`)).toThrow(/63/)
    expect(() => signatureParts('hello')).toThrow(/hex/)
  })
})
