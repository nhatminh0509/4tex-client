import { describe, expect, it } from 'vitest'
import { domainType, parseTypedData, typedDataHashes } from './typed-data'

// The example of the EIP-712 specification, with its published hashes.
const MAIL = {
  types: {
    EIP712Domain: [
      { name: 'name', type: 'string' }, { name: 'version', type: 'string' },
      { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' },
    ],
    Person: [{ name: 'name', type: 'string' }, { name: 'wallet', type: 'address' }],
    Mail: [{ name: 'from', type: 'Person' }, { name: 'to', type: 'Person' }, { name: 'contents', type: 'string' }],
  },
  primaryType: 'Mail',
  domain: { name: 'Ether Mail', version: '1', chainId: 1, verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC' },
  message: {
    from: { name: 'Cow', wallet: '0xCD2a3d9F938E13CD947Ec05AbC7FE734Df8DD826' },
    to: { name: 'Bob', wallet: '0xbBbBBBBbbBBBbbbBbbBbbbbBBbBbbbbBbBbbBBbB' },
    contents: 'Hello, Bob!',
  },
}

describe('parseTypedData and typedDataHashes', () => {
  it('gives the hashes of the EIP-712 example', () => {
    const hashes = typedDataHashes(parseTypedData(JSON.stringify(MAIL)))
    expect(hashes.encodeType).toBe('Mail(Person from,Person to,string contents)Person(string name,address wallet)')
    expect(hashes.domainSeparator).toBe('0xf2cee375fa42b42143804025fc449deafd50cc031ca257e0b194a650a912090f')
    expect(hashes.structHash).toBe('0xc52c0ee5d84264471806290a3f2c4cecfc5490626bf912d01f240d7a274b371e')
    expect(hashes.digest).toBe('0xbe609aee343fb3c4b28e1df9e632fca64fcfaede20f02e86244efddf30957bd2')
  })

  it('derives EIP712Domain from the domain when it is left out', () => {
    const { EIP712Domain: _, ...types } = MAIL.types
    const hashes = typedDataHashes(parseTypedData(JSON.stringify({ ...MAIL, types })))
    expect(hashes.digest).toBe('0xbe609aee343fb3c4b28e1df9e632fca64fcfaede20f02e86244efddf30957bd2')
  })

  it('says what is wrong', () => {
    expect(() => parseTypedData('{')).toThrow(/Invalid JSON/)
    expect(() => parseTypedData(JSON.stringify({ ...MAIL, primaryType: 'Letter' }))).toThrow(/Letter/)
    expect(() => parseTypedData(JSON.stringify({ ...MAIL, domain: { ...MAIL.domain, foo: 1 } }))).toThrow(/domain.foo/)
    expect(() => parseTypedData(JSON.stringify({ ...MAIL, message: { ...MAIL.message, to: { name: 'Bob', wallet: '0x12' } } }))).toThrow(/wallet/)
  })
})

describe('domainType', () => {
  it('keeps the fields a domain has, in the standard order', () => {
    expect(domainType({ verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC', name: 'A', chainId: 1 }).map((f) => f.name))
      .toEqual(['name', 'chainId', 'verifyingContract'])
  })
})
