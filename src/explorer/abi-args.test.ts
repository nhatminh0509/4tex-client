import { describe, expect, it } from 'vitest'
import { encodeFunctionData, parseAbiItem, type AbiFunction } from 'viem'
import { argTexts, parseArgs, parseNativeAmount, placeholderFor } from './abi-args'

const fn = (sig: string) => parseAbiItem(sig) as AbiFunction
const LOWER = '0x00000000000000000000000000000000000000aa'
const CHECKSUM = '0x00000000000000000000000000000000000000AA'

describe('parseArgs', () => {
  it('reads scalars typed as text', () => {
    const f = fn('function f(address a, uint256 n, int8 m, bool b, bytes32 h, bytes d, string s)')
    expect(parseArgs(f.inputs, [LOWER, '1000000000000000000', '-5', 'true', `0x${'11'.repeat(32)}`, '0xdead', 'hi'])).toEqual([
      CHECKSUM, 10n ** 18n, -5n, true, `0x${'11'.repeat(32)}`, '0xdead', 'hi',
    ])
    expect(parseArgs(fn('function f(uint256 n)').inputs, ['0xff'])).toEqual([255n])
    expect(parseArgs(fn('function f(uint256 n)').inputs, ['1_000'])).toEqual([1000n])
  })

  it('reads arrays and tuples as JSON, with numbers as JSON numbers or strings', () => {
    const f = fn('function f(address[] list, uint8[2] pair, (address to, uint256 amount) t, (uint256 x, bool y)[] many)')
    const args = parseArgs(f.inputs, [`["${LOWER}"]`, '[1, "2"]', `{"to": "${LOWER}", "amount": "5"}`, '[["7", true], [8, "false"]]'])
    expect(args).toEqual([[CHECKSUM], [1n, 2n], { to: CHECKSUM, amount: 5n }, [[7n, true], [8n, false]]])
    // The values encode as viem expects.
    expect(() => encodeFunctionData({ abi: [f], functionName: 'f', args: args as never })).not.toThrow()
  })

  it('says which argument is wrong and why', () => {
    expect(() => parseArgs(fn('function f(address to)').inputs, ['0x12'])).toThrow('to: expected a 0x address')
    expect(() => parseArgs(fn('function f(uint8 n)').inputs, ['256'])).toThrow('n: out of range for uint8')
    expect(() => parseArgs(fn('function f(uint256 n)').inputs, ['-1'])).toThrow('out of range')
    expect(() => parseArgs(fn('function f(uint256 n)').inputs, ['1.5'])).toThrow('is not an integer')
    expect(() => parseArgs(fn('function f(uint256[] n)').inputs, ['[1e30]'])).toThrow('as a string of digits')
    expect(() => parseArgs(fn('function f(bytes4 s)').inputs, ['0x1234'])).toThrow('exactly 4 bytes')
    expect(() => parseArgs(fn('function f(bool b)').inputs, ['yes'])).toThrow('true or false')
    expect(() => parseArgs(fn('function f(uint8[2] p)').inputs, ['[1]'])).toThrow('expected 2 elements')
    expect(() => parseArgs(fn('function f((uint256 a, uint256 b) t)').inputs, ['{"a": 1}'])).toThrow('missing field "b"')
    expect(() => parseArgs(fn('function f(uint256[] n)').inputs, ['nope'])).toThrow('expected JSON')
  })
})

describe('parseNativeAmount', () => {
  it('reads ether units, empty as zero', () => {
    expect(parseNativeAmount('')).toBe(0n)
    expect(parseNativeAmount('1.5')).toBe(1500000000000000000n)
    expect(parseNativeAmount('.25')).toBe(250000000000000000n)
    expect(() => parseNativeAmount('1,5')).toThrow('is not an amount')
  })
})

describe('placeholderFor', () => {
  it('hints how to type each kind', () => {
    const f = fn('function f(address a, uint256 n, address[] l, (uint256 x) t)')
    expect(f.inputs.map(placeholderFor)).toEqual(['0x…', 'uint256 (digits or 0x hex)', 'JSON array, e.g. ["0x…"]', 'JSON, e.g. ["0x…", "1"] or {"field": …}'])
  })
})

describe('argTexts', () => {
  it('writes decoded values as the texts parseArgs reads back', () => {
    const f = fn('function f(address a, uint256 n, bool b, bytes d, string s, address[] l, (uint256 x, bool y)[] many)')
    const args = [CHECKSUM, 10n ** 18n, true, '0xdead', 'a, b', [CHECKSUM], [{ x: 7n, y: false }]]
    const texts = argTexts(f.inputs, args)
    expect(texts).toEqual([CHECKSUM, '1000000000000000000', 'true', '0xdead', 'a, b', `["${CHECKSUM}"]`, '[{"x":"7","y":false}]'])
    expect(parseArgs(f.inputs, texts)).toEqual(args)
  })
})
