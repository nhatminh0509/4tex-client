import { describe, expect, it } from 'vitest'
import { decodeValues, encodeValues, parseTypeList, typeOf } from './abi-encode'

const ADDRESS = '0x0000000000000000000000000000000000000001'

describe('parseTypeList', () => {
  it('reads named and unnamed types, with or without outer brackets', () => {
    expect(parseTypeList('uint256 amount, address').map((p) => p.type)).toEqual(['uint256', 'address'])
    expect(parseTypeList('(uint256,bool)').map((p) => p.type)).toEqual(['uint256', 'bool'])
    expect(parseTypeList('(address,uint24) key, bool').map(typeOf)).toEqual(['(address,uint24)', 'bool'])
    expect(parseTypeList('')).toEqual([])
  })

  it('throws on a list that is not valid', () => {
    expect(() => parseTypeList('uint257')).toThrow()
  })
})

describe('encodeValues and decodeValues', () => {
  it('encodes as abi.encode and abi.encodePacked, and decodes back', () => {
    const params = parseTypeList('uint256, address')
    const { encoded, packed } = encodeValues(params, ['1', ADDRESS])
    expect(encoded).toBe(`0x${'0'.repeat(63)}1${'0'.repeat(63)}1`)
    expect(packed).toBe(`0x${'0'.repeat(63)}1${ADDRESS.slice(2)}`)
    expect(decodeValues(params, encoded)).toEqual(['1', ADDRESS])
  })

  it('keeps the standard encoding when packed encoding cannot take a tuple', () => {
    const params = parseTypeList('(uint256,bool)[]')
    const result = encodeValues(params, ['[["1", true]]'])
    expect(result.encoded).toMatch(/^0x/)
    expect(result.packed).toBeUndefined()
    expect(result.packedError).toBeDefined()
    expect(decodeValues(params, result.encoded)).toEqual(['[["1",true]]'])
  })

  it('names the parameter whose value is wrong', () => {
    expect(() => encodeValues(parseTypeList('address to'), ['nope'])).toThrow(/to:/)
  })
})
