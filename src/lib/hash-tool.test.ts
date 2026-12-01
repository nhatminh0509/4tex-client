import { describe, expect, it } from 'vitest'
import { hashesOf, hashInputBytes, signatureOf } from './hash-tool'

describe('hashInputBytes', () => {
  it('reads text as UTF-8 and hex as bytes', () => {
    expect(hashInputBytes('abc', 'text')).toEqual({ bytes: '0x616263' })
    expect(hashInputBytes('0x616263', 'hex')).toEqual({ bytes: '0x616263' })
    expect(hashInputBytes('ABCD', 'hex')).toEqual({ bytes: '0xabcd' })
  })

  it('rejects text that is not hex', () => {
    expect(hashInputBytes('0xzz', 'hex').error).toBeDefined()
    expect(hashInputBytes('0xabc', 'hex').error).toBeDefined()
  })
})

describe('hashesOf', () => {
  it('matches the known hashes of empty input and "abc"', () => {
    expect(hashesOf('0x').keccak256).toBe('0xc5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470')
    expect(hashesOf('0x616263').sha256).toBe('0xba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(hashesOf('0x616263').ripemd160).toBe('0x8eb208f7e05d987a9b044a8e98c6b087f15a0bfc')
  })
})

describe('signatureOf', () => {
  it('gives the selector and topic of a signature written either way', () => {
    expect(signatureOf('transfer(address,uint256)')?.selector).toBe('0xa9059cbb')
    expect(signatureOf('function transfer(address to, uint256 amount) external returns (bool)')).toMatchObject({ signature: 'transfer(address,uint256)', selector: '0xa9059cbb' })
    expect(signatureOf('event Transfer(address indexed from, address indexed to, uint256 value)')?.topic)
      .toBe('0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef')
  })

  it('ignores text that is not a signature', () => {
    expect(signatureOf('hello world')).toBeUndefined()
    expect(signatureOf('')).toBeUndefined()
  })
})
