import { describe, expect, it } from 'vitest'
import { hexInputBytes, hexViews, padBytes, sliceBytes, utf8Of } from './hex-bytes'

describe('hexInputBytes', () => {
  it('reads each kind of input', () => {
    expect(hexInputBytes('abc', 'text').hex).toBe('0x616263')
    expect(hexInputBytes('0x616263', 'hex').hex).toBe('0x616263')
    expect(hexInputBytes('fff', 'hex').hex).toBe('0x0fff')
    expect(hexInputBytes('255', 'decimal').hex).toBe('0xff')
    expect(hexInputBytes('1_000', 'decimal').hex).toBe('0x03e8')
    expect(hexInputBytes('[97, 98, 0x63]', 'bytes').hex).toBe('0x616263')
  })

  it('explains input it cannot read', () => {
    expect(hexInputBytes('0xzz', 'hex').error).toBeDefined()
    expect(hexInputBytes('1.5', 'decimal').error).toBeDefined()
    expect(hexInputBytes('[256]', 'bytes').error).toBeDefined()
    expect(hexInputBytes('  ', 'hex')).toEqual({})
  })
})

describe('slicing and padding', () => {
  it('slices from the start or the end', () => {
    expect(sliceBytes('0x11223344', 1, 2)).toBe('0x2233')
    expect(sliceBytes('0x11223344', -1)).toBe('0x44')
    expect(sliceBytes('0x11223344', 9)).toBe('0x')
  })

  it('pads on either side, and refuses values that are too long', () => {
    expect(padBytes('0x01', 4, 'left')).toBe('0x00000001')
    expect(padBytes('0x01', 4, 'right')).toBe('0x01000000')
    expect(() => padBytes('0x0102', 1, 'left')).toThrow()
  })
})

describe('hexViews', () => {
  it('writes the bytes as a number, text, a byte array and bytes32', () => {
    const views = hexViews('0x616263')
    expect(views).toMatchObject({ decimal: '6382179', text: 'abc', bytes: '[97, 98, 99]', size: 3 })
    expect(views.bytes32).toBe(`0x616263${'0'.repeat(58)}`)
    expect(utf8Of(views.bytes32!.slice(0, 8) as `0x${string}`)).toBe('abc')
  })

  it('leaves out text that is not UTF-8 and bytes32 for longer values', () => {
    expect(hexViews('0xff').text).toBeUndefined()
    expect(hexViews(`0x${'00'.repeat(33)}`).bytes32).toBeUndefined()
    expect(hexViews('0x').decimal).toBe('0')
  })
})
