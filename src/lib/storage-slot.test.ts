import { concat, encodeAbiParameters, keccak256, numberToHex, stringToHex } from 'viem'
import { describe, expect, it } from 'vitest'
import { arraySlot, ERC1967_SLOTS, erc7201Slot, mappingSlot, slotOf, slotValueViews } from './storage-slot'

const ALICE = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'
const slot32 = (n: number) => numberToHex(n, { size: 32 })

describe('slotOf', () => {
  it('reads decimal and hex', () => {
    expect(slotOf('3')).toBe(slot32(3))
    expect(slotOf('0x0a')).toBe(slot32(10))
    expect(() => slotOf('x')).toThrow()
    expect(() => slotOf(`0x1${'0'.repeat(64)}`)).toThrow()
  })
})

describe('mappingSlot', () => {
  it('hashes a value key with its slot, as balances[alice] at slot 0 is stored', () => {
    const expected = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [ALICE, 0n]))
    expect(mappingSlot('0', [{ type: 'address', value: ALICE }])).toBe(expected)
  })

  it('nests keys, as allowance[owner][spender] is stored', () => {
    const first = keccak256(encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [ALICE, 1n]))
    const second = keccak256(concat([encodeAbiParameters([{ type: 'uint256' }], [5n]), first]))
    expect(mappingSlot('1', [{ type: 'address', value: ALICE }, { type: 'uint256', value: '5' }])).toBe(second)
  })

  it('hashes a string key as its raw bytes', () => {
    expect(mappingSlot('2', [{ type: 'string', value: 'abc' }])).toBe(keccak256(concat([stringToHex('abc'), slot32(2)])))
  })

  it('names a key it cannot read', () => {
    expect(() => mappingSlot('0', [{ type: 'address', value: 'nope' }])).toThrow(/key 1/)
  })
})

describe('arraySlot', () => {
  it('starts at keccak256 of the slot and steps by the element size', () => {
    const start = BigInt(keccak256(slot32(4)))
    expect(arraySlot('4', '0')).toBe(numberToHex(start, { size: 32 }))
    expect(arraySlot('4', '3', '2')).toBe(numberToHex(start + 6n, { size: 32 }))
  })
})

describe('fixed slots', () => {
  it('match the ERC-1967 constants', () => {
    expect(ERC1967_SLOTS.find((s) => s.id === 'implementation')?.slot)
      .toBe(numberToHex(BigInt(keccak256(stringToHex('eip1967.proxy.implementation'))) - 1n, { size: 32 }))
    expect(ERC1967_SLOTS.find((s) => s.id === 'admin')?.slot)
      .toBe(numberToHex(BigInt(keccak256(stringToHex('eip1967.proxy.admin'))) - 1n, { size: 32 }))
  })

  it('give the EIP-7201 root of the example in the spec', () => {
    expect(erc7201Slot('example.main')).toBe('0x183a6125c38840424c4a85fa12bab2ab606c4b6d0e7cc73c0c06ba5300eab500')
  })
})

describe('slotValueViews', () => {
  it('reads an address held in the low bytes', () => {
    const views = slotValueViews(`0x000000000000000000000000${ALICE.slice(2).toLowerCase()}`)
    expect(views.address).toBe(ALICE)
    expect(slotValueViews('0x01')).toMatchObject({ uint: '1', hex: slot32(1) })
    expect(slotValueViews('0x00').address).toBeUndefined()
  })
})
