import { keccak256, stringToHex } from 'viem'
import { describe, expect, it } from 'vitest'
import { create2Address, createAddress, initCodeHashOf, saltOf } from './create-address'

const ZERO = '0x0000000000000000000000000000000000000000'

describe('createAddress', () => {
  it('matches the well-known CREATE example', () => {
    expect(createAddress('0x6ac7ea33f8831ea9dcc53393aaa88b25a785dbf0', '0').toLowerCase()).toBe('0xcd234a471b72ba2f1ccf0a70fcaba648a5eecd8d')
    expect(createAddress('0x6ac7ea33f8831ea9dcc53393aaa88b25a785dbf0', '1').toLowerCase()).toBe('0x343c43a37d37dff08ae8c4a11544c718abb4fcf8')
  })

  it('refuses a nonce or deployer it cannot read', () => {
    expect(() => createAddress('0x6ac7ea33f8831ea9dcc53393aaa88b25a785dbf0', '-1')).toThrow()
    expect(() => createAddress('nope', '0')).toThrow()
  })
})

describe('create2Address', () => {
  // The examples of EIP-1014.
  it('matches the EIP-1014 examples', () => {
    expect(create2Address(ZERO, '0x00', '0x00')).toBe('0x4D1A2e2bB4F88F0250f26Ffff098B0b30B26BF38')
    expect(create2Address('0xdeadbeef00000000000000000000000000000000', '0x00', '0x00')).toBe('0xB928f69Bb1D91Cd65274e3c79d8986362984fDA3')
    expect(create2Address('0x00000000000000000000000000000000deadbeef', '0x00000000000000000000000000000000000000000000000000000000cafebabe', '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef'))
      .toBe('0x1d8bfDC5D46DC4f61D6b6115972536eBE6A8854C')
    expect(create2Address(ZERO, '0x', '0x')).toBe('0xE33C0C7F7df4809055C3ebA6c09CFe4BaF1BD9e0')
  })

  it('takes a 32-byte init code as its hash', () => {
    expect(create2Address(ZERO, '0x00', keccak256('0x00'))).toBe('0x4D1A2e2bB4F88F0250f26Ffff098B0b30B26BF38')
    expect(initCodeHashOf('0x00')).toBe(keccak256('0x00'))
  })
})

describe('saltOf', () => {
  it('pads hex and hashes any other text', () => {
    expect(saltOf('0x01')).toEqual({ salt: `0x${'0'.repeat(62)}01`, hashed: false })
    expect(saltOf('my-salt')).toEqual({ salt: keccak256(stringToHex('my-salt')), hashed: true })
  })
})
