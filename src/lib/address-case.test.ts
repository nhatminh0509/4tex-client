import { describe, expect, it } from 'vitest'
import { lowerAddress } from './address-case'

describe('lowerAddress', () => {
  it('lowercases a checksummed address', () => {
    expect(lowerAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')).toBe('0x833589fcd6edb6e08f4c7c32d4f71b54bda02913')
  })

  it('leaves text that is not an address unchanged', () => {
    const hash = '0xDDF252AD1BE2C89B69C2B068FC378DAA952BA7F163C4A11628F55A4DF523B3EF'
    expect(lowerAddress(hash)).toBe(hash)
    expect(lowerAddress('native')).toBe('native')
  })
})
