import { describe, expect, it } from 'vitest'
import { hashTypedData, keccak256, toHex } from 'viem'
import { emptyMessage, encodeType, normalizeStruct, structParams } from './eip712-types'

const MAKER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8' as const
const DOMAIN = { name: 'Exchange', version: '1', chainId: 1, verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC' } as const
const ORDER_TYPES = {
  Order: [{ name: 'maker', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'fee', type: 'Fee' }],
  Fee: [{ name: 'bps', type: 'uint16' }, { name: 'to', type: 'address' }],
} as const

describe('encodeType', () => {
  it('puts the struct first and the structs it uses after it', () => {
    expect(encodeType(ORDER_TYPES, 'Order')).toBe('Order(address maker,uint256 amount,Fee fee)Fee(uint16 bps,address to)')
  })

  it('gives the EIP-2612 permit type hash', () => {
    const types = {
      Permit: [
        { name: 'owner', type: 'address' }, { name: 'spender', type: 'address' }, { name: 'value', type: 'uint256' },
        { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' },
      ],
    }
    expect(keccak256(toHex(encodeType(types, 'Permit')))).toBe('0x6e71edae12b1b97f4d1f60370fef10105fa2faae0126114a169c64845d6126c9')
  })

  it('sorts the structs a type uses by name', () => {
    const types = { Mail: [{ name: 'from', type: 'Person' }, { name: 'att', type: 'Attachment[]' }], Person: [{ name: 'name', type: 'string' }], Attachment: [{ name: 'data', type: 'bytes' }] }
    expect(encodeType(types, 'Mail')).toBe('Mail(Person from,Attachment[] att)Attachment(bytes data)Person(string name)')
  })
})

describe('emptyMessage and normalizeStruct', () => {
  it('lays out every field, nested ones included', () => {
    expect(emptyMessage(ORDER_TYPES, 'Order')).toEqual({ maker: '', amount: '', fee: { bps: '', to: '' } })
  })

  it('converts typed text to values that hash like typed values, and names a bad field', () => {
    const message = normalizeStruct(ORDER_TYPES, 'Order', { maker: MAKER.toLowerCase(), amount: '1000000', fee: { bps: 30, to: MAKER } })
    expect(message).toEqual({ maker: MAKER, amount: 1000000n, fee: { bps: 30n, to: MAKER } })
    expect(hashTypedData({ domain: DOMAIN, types: ORDER_TYPES, primaryType: 'Order', message: message as never }))
      .toBe(hashTypedData({ domain: DOMAIN, types: ORDER_TYPES, primaryType: 'Order', message: { maker: MAKER, amount: 1000000n, fee: { bps: 30, to: MAKER } } }))
    expect(() => normalizeStruct(ORDER_TYPES, 'Order', { maker: MAKER, amount: 'abc', fee: { bps: 1, to: MAKER } })).toThrow(/amount/)
  })
})

describe('structParams', () => {
  it('gives the fields as ABI parameters, with structs as tuples', () => {
    const types = { Batch: [{ name: 'owner', type: 'address' }, { name: 'calls', type: 'Call[]' }], Call: [{ name: 'to', type: 'address' }, { name: 'data', type: 'bytes' }] }
    expect(structParams(types, 'Batch')).toEqual([
      { name: 'owner', type: 'address' },
      { name: 'calls', type: 'tuple[]', components: [{ name: 'to', type: 'address' }, { name: 'data', type: 'bytes' }] },
    ])
  })

  it('does not fail on a struct that contains itself', () => {
    const types = { Node: [{ name: 'data', type: 'bytes' }, { name: 'children', type: 'Node[]' }] }
    expect(structParams(types, 'Node')).toEqual([{ name: 'data', type: 'bytes' }, { name: 'children', type: 'string' }])
  })
})
