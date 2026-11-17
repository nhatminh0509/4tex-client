import { describe, expect, it } from 'vitest'
import { encodeAbiParameters, encodeErrorResult, encodeEventTopics, encodeFunctionData, getAddress, parseAbi, type Hex } from 'viem'
import { decodeManual, normalizeHex, parseAbiInput, parseManualInput } from './manual-decode'

const USER = getAddress('0x00000000000000000000000000000000000000aa')
const OTHER = getAddress('0x00000000000000000000000000000000000000bb')
const BASE = 8453

const erc20Abi = parseAbi([
  'function transfer(address to, uint256 amount) returns (bool)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
])

const transferData = encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [OTHER, 42n] })
const transferTopics = encodeEventTopics({ abi: erc20Abi, eventName: 'Transfer', args: { from: USER, to: OTHER } }) as Hex[]
const transferValue = encodeAbiParameters([{ type: 'uint256' }], [42n])
const noLookup = async () => new Map()

describe('normalizeHex', () => {
  it('accepts hex with or without the 0x prefix and rejects odd or non-hex text', () => {
    expect(normalizeHex(' 0xABcd ')).toBe('0xabcd')
    expect(normalizeHex('abcd')).toBe('0xabcd')
    expect(normalizeHex('0xabc')).toBeUndefined()
    expect(normalizeHex('0xzz')).toBeUndefined()
  })
})

describe('parseManualInput', () => {
  it('reads calldata and requires a full 4-byte selector', () => {
    expect(parseManualInput({ mode: 'calldata', data: transferData, topics: '', eventData: '' }).input).toEqual({ kind: 'calldata', data: transferData })
    expect(parseManualInput({ mode: 'calldata', data: '', topics: '', eventData: '' }).error).toMatch(/Paste/)
    expect(parseManualInput({ mode: 'calldata', data: '0x12', topics: '', eventData: '' }).error).toMatch(/selector/)
  })

  it('reads event topics separated by lines, spaces or commas, and allows empty data', () => {
    const parsed = parseManualInput({ mode: 'event', data: '', topics: transferTopics.join('\n'), eventData: '' })
    expect(parsed.input).toEqual({ kind: 'event', topics: transferTopics, data: '0x' })
    const spaced = parseManualInput({ mode: 'event', data: '', topics: transferTopics.join(', '), eventData: transferValue })
    expect(spaced.input).toMatchObject({ topics: transferTopics, data: transferValue })
  })

  it('reports a topic that is not 32 bytes', () => {
    expect(parseManualInput({ mode: 'event', data: '', topics: '0x1234', eventData: '' }).error).toMatch(/Topic 0/)
    expect(parseManualInput({ mode: 'event', data: '', topics: '', eventData: '' }).error).toMatch(/topics/)
  })
})

describe('parseAbiInput', () => {
  it('reads human-readable signatures, with or without a keyword', () => {
    const { abi } = parseAbiInput('transfer(address,uint256)\nevent Transfer(address indexed from, address indexed to, uint256 value)')
    expect(abi?.map((i) => (i as { name: string }).name)).toEqual(['transfer', 'Transfer'])
    expect(abi?.[1].type).toBe('event')
  })

  it('reads a JSON ABI and reports a bad one', () => {
    expect(parseAbiInput('[{"type":"function","name":"foo","inputs":[],"stateMutability":"view"}]').abi).toHaveLength(1)
    expect(parseAbiInput('not an abi(').error).toMatch(/Not a JSON ABI/)
    expect(parseAbiInput('  ').abi).toBeUndefined()
  })
})

describe('decodeManual', () => {
  it('decodes calldata with the ABI the user chose, by its name', async () => {
    const abi = parseAbi(['function transfer(address to, uint256 amount) returns (bool)'])
    const decoded = await decodeManual({ kind: 'calldata', data: transferData }, { abi, abiName: 'My token', chainId: BASE, lookup: noLookup })
    expect(decoded).toMatchObject({ name: 'transfer', signature: 'transfer(address,uint256)', source: 'user', abiName: 'My token' })
    expect(decoded?.params.map((p) => p.name)).toEqual(['to', 'amount'])
  })

  it('decodes calldata and events with the common ABIs when none is chosen', async () => {
    const call = await decodeManual({ kind: 'calldata', data: transferData }, { chainId: BASE, lookup: noLookup })
    expect(call).toMatchObject({ name: 'transfer', source: 'built-in' })
    const log = await decodeManual({ kind: 'event', topics: transferTopics, data: transferValue }, { chainId: BASE, lookup: noLookup })
    expect(log).toMatchObject({ name: 'Transfer', source: 'built-in' })
    expect(log?.params.find((p) => p.name === 'value')?.value).toBe(42n)
  })

  it('decodes an event with a chosen ABI', async () => {
    const abi = parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)'])
    const decoded = await decodeManual({ kind: 'event', topics: transferTopics, data: transferValue }, { abi, chainId: BASE, lookup: noLookup })
    expect(decoded).toMatchObject({ name: 'Transfer', source: 'user' })
  })

  it('names an unknown call from the signature lookup, marked as guessed', async () => {
    const foo = encodeFunctionData({ abi: parseAbi(['function foo(uint256 x)']), functionName: 'foo', args: [5n] })
    const lookup = async () => new Map([[foo.slice(0, 10).toLowerCase() as Hex, ['foo(uint256)']]])
    const decoded = await decodeManual({ kind: 'calldata', data: foo }, { chainId: BASE, lookup })
    expect(decoded).toMatchObject({ name: 'foo', source: 'guessed' })
  })

  it('returns nothing when no ABI or signature knows the data', async () => {
    const unknown = '0xdeadbeef' as Hex
    expect(await decodeManual({ kind: 'calldata', data: unknown }, { chainId: BASE, lookup: noLookup })).toBeUndefined()
  })

  it('treats a failing signature lookup as no answer', async () => {
    const lookup = async () => { throw new Error('offline') }
    expect(await decodeManual({ kind: 'calldata', data: '0xdeadbeef' }, { chainId: BASE, lookup })).toBeUndefined()
  })
})

describe('revert data', () => {
  const blockedAbi = parseAbi(['error Blocked(address user)'])
  const blocked = encodeErrorResult({ abi: blockedAbi, errorName: 'Blocked', args: [USER] })

  it('reads the error mode and needs at least a selector', () => {
    expect(parseManualInput({ mode: 'error', data: blocked, topics: '', eventData: '' }).input).toEqual({ kind: 'error', data: blocked })
    expect(parseManualInput({ mode: 'error', data: '', topics: '', eventData: '' }).error).toMatch(/revert data/)
    expect(parseManualInput({ mode: 'error', data: '0x12', topics: '', eventData: '' }).error).toMatch(/selector/)
  })

  it('decodes a custom error with the ABI the user chose', async () => {
    const decoded = await decodeManual({ kind: 'error', data: blocked }, { abi: blockedAbi, abiName: 'Hook', chainId: BASE, lookup: noLookup })
    expect(decoded).toMatchObject({ name: 'Blocked', signature: 'Blocked(address)', source: 'user', abiName: 'Hook' })
    expect(decoded?.params[0].value).toBe(USER)
  })

  it('decodes Error(string) without any ABI', async () => {
    const data = encodeErrorResult({ abi: parseAbi(['error Error(string)']), errorName: 'Error', args: ['STF'] })
    const decoded = await decodeManual({ kind: 'error', data }, { chainId: BASE, lookup: noLookup })
    expect(decoded).toMatchObject({ name: 'Error', source: 'built-in' })
    expect(decoded?.params[0].value).toBe('STF')
  })

  it('names an unknown error from the signature lookup, marked as guessed', async () => {
    const lookup = async () => new Map([[blocked.slice(0, 10).toLowerCase() as Hex, ['Blocked(address)']]])
    const decoded = await decodeManual({ kind: 'error', data: blocked }, { chainId: BASE, lookup })
    expect(decoded).toMatchObject({ name: 'Blocked', source: 'guessed' })
  })
})
