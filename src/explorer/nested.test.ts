import { beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeFunctionData, getAddress, parseAbi, type Abi, type Address, type Hex } from 'viem'
import { bindAbi, saveAbiRecord } from '../lib/abi-store'
import { decodeCall, decodeTx, type Decoded } from './decode'
import { decodeNestedCall, guessNestedCall, looksLikeCalldata, siblingHints, type NestedContext } from './nested'
import type { DecodedParam } from './params'
import type { ProxyClient } from './proxy'

const TOKEN = getAddress('0x00000000000000000000000000000000000000c1')
const VAULT = getAddress('0x00000000000000000000000000000000000000d2')
const USER = getAddress('0x00000000000000000000000000000000000000aa')

const botAbi = parseAbi(['function makeCalls(address[] targets, bytes[] data)', 'function exec(address target, bytes data)'])
const vaultAbi = parseAbi(['function deposit(uint256 assets, address receiver) returns (uint256)'])
const batchAbi = parseAbi(['function multicall(bytes[] data) returns (bytes[])'])
const erc20 = parseAbi(['function transfer(address to, uint256 amount) returns (bool)'])

const noProxy: ProxyClient = { getStorageAt: async () => undefined, readContract: async () => USER }
const ctx = (over: Partial<NestedContext> = {}): NestedContext => ({ chainId: 8453, contracts: {}, library: [], ...over })
const p = (name: string, type: string, value: unknown): DecodedParam => ({ name, type, value })

beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() { return data.size },
  })
})

describe('siblingHints', () => {
  it('pairs bytes with the address next to it, and bytes[] with address[] by position', () => {
    expect(siblingHints([p('target', 'address', USER), p('data', 'bytes', '0x')])).toEqual([undefined, USER])
    const hints = siblingHints([p('targets', 'address[]', [TOKEN, VAULT]), p('data', 'bytes[]', ['0x', '0x'])])
    expect(hints[1]).toEqual([TOKEN, VAULT])
    expect(siblingHints([p('to', 'address', TOKEN), p('data', 'bytes[]', ['0x'])])[1]).toBe(TOKEN)
  })

  it('prefers a parameter named like a target, and gives up when several addresses are ambiguous', () => {
    expect(siblingHints([p('owner', 'address', USER), p('target', 'address', TOKEN), p('data', 'bytes', '0x')])[2]).toBe(TOKEN)
    expect(siblingHints([p('a', 'address', USER), p('b', 'address', TOKEN), p('data', 'bytes', '0x')])[2]).toBeUndefined()
    expect(siblingHints([p('amount', 'uint256', 1n), p('data', 'bytes', '0x')])[1]).toBeUndefined()
  })
})

describe('siblingHints with trailing underscores', () => {
  it('reads a target named like targets_ from a makeCalls(address[] targets_, uint256[] msgValues_, bytes[] callDatas_)', () => {
    const hints = siblingHints([p('targets_', 'address[]', [TOKEN]), p('msgValues_', 'uint256[]', [0n]), p('callDatas_', 'bytes[]', ['0x'])])
    expect(hints[2]).toEqual([TOKEN])
    expect(siblingHints([p('owner', 'address', USER), p('_target', 'address', TOKEN), p('_data', 'bytes', '0x')])[2]).toBe(TOKEN)
  })
})

describe('looksLikeCalldata', () => {
  it('accepts a selector plus whole words only', () => {
    expect(looksLikeCalldata('0xa9059cbb')).toBe(true)
    expect(looksLikeCalldata(`0xa9059cbb${'00'.repeat(64)}`)).toBe(true)
    expect(looksLikeCalldata(`0xa9059cbb${'00'.repeat(31)}`)).toBe(false)
    expect(looksLikeCalldata('0x1234')).toBe(false)
    expect(looksLikeCalldata('0x')).toBe(false)
  })
})

describe('guessNestedCall', () => {
  const swapAbi = parseAbi(['function swap((address token, uint256 amount, address to, uint256 min) order, (address router, uint256 value, bytes data) route)'])
  const data = encodeFunctionData({
    abi: swapAbi, functionName: 'swap',
    args: [{ token: TOKEN, amount: 5n, to: USER, min: 1n }, { router: VAULT, value: 0n, data: '0xdeadbeef' }],
  })
  const swapSig = 'swap((address,uint256,address,uint256),(address,uint256,bytes))'

  it('decodes long calldata with a tuple signature from the database, marked as guessed', () => {
    const d = guessNestedCall(data, ['mintPro(uint256)', swapSig]) as Decoded
    expect(d).toMatchObject({ name: 'swap', source: 'guessed', signature: swapSig })
    // A signature carries no field names, so tuples come back as arrays and are read by position.
    expect(d.params.map((x) => x.name)).toEqual(['arg0', 'arg1'])
    expect((d.params[0].value as unknown[])[1]).toBe(5n)
    expect((d.params[1].value as unknown[])[2]).toBe('0xdeadbeef')
  })

  it('rejects a short signature that would only read the first word of long calldata', () => {
    expect(guessNestedCall(data, ['mintPro(uint256)'])).toBeUndefined()
    expect(guessNestedCall(data, [])).toBeUndefined()
  })
})

describe('decodeNestedCall', () => {
  const deposit = encodeFunctionData({ abi: vaultAbi, functionName: 'deposit', args: [5n, USER] })
  const transfer = encodeFunctionData({ abi: erc20, functionName: 'transfer', args: [USER, 7n] })

  it('uses the ABI of the target when it is known, even without an exact re-encoding', () => {
    bindAbi(8453, VAULT, saveAbiRecord({ name: 'Vault', abi: vaultAbi }))
    expect(decodeNestedCall(deposit, ctx(), VAULT)).toMatchObject({ name: 'deposit', source: 'user' })
    // Trailing bytes after canonical calldata: accepted when the target's ABI says it is that call.
    expect(decodeNestedCall(`${deposit}00`, ctx(), VAULT)).toMatchObject({ name: 'deposit' })
  })

  it('without a target accepts only an exact re-encoding, from tx ABIs, common ABIs or the library', () => {
    expect(decodeNestedCall(transfer, ctx())).toMatchObject({ name: 'transfer', source: 'built-in' })
    expect(decodeNestedCall(`${transfer}00`, ctx())).toBeUndefined()
    expect(decodeNestedCall(deposit, ctx())).toBeUndefined()
    expect(decodeNestedCall(deposit, ctx({ library: vaultAbi }))).toMatchObject({ name: 'deposit', source: 'library' })
    const contracts = { [VAULT]: { abi: vaultAbi, source: 'sourcify' as const } }
    expect(decodeNestedCall(deposit, ctx({ contracts }))).toMatchObject({ source: 'sourcify' })
  })

  it('ignores bytes that are too short or only look like a selector', () => {
    expect(decodeNestedCall('0x1234', ctx())).toBeUndefined()
    expect(decodeNestedCall('0xa9059cbb' as Hex, ctx())).toBeUndefined()
  })

  it('decodes a call that carries calls that carry calls, each with its own ABI', () => {
    const inner = encodeFunctionData({ abi: batchAbi, functionName: 'multicall', args: [[deposit]] })
    const makeCalls = encodeFunctionData({ abi: botAbi, functionName: 'makeCalls', args: [[VAULT, TOKEN], [inner, transfer]] })
    const c = ctx({ library: [...botAbi, ...vaultAbi, ...batchAbi] })

    const top = decodeCall(botAbi, makeCalls, 'user') as Decoded
    expect(top.name).toBe('makeCalls')
    const hints = siblingHints(top.params)
    const data = top.params[1].value as Hex[]
    const hintFor = (i: number) => (hints[1] as readonly Address[])[i]
    expect(hintFor(0)).toBe(VAULT)

    const first = decodeNestedCall(data[0], c, hintFor(0)) as Decoded
    expect(first).toMatchObject({ name: 'multicall', source: 'library' })
    const second = decodeNestedCall((first.params[0].value as Hex[])[0], c) as Decoded
    expect(second).toMatchObject({ name: 'deposit', source: 'library' })
    expect(second.params.map((x) => x.value)).toEqual([5n, USER])
    expect(decodeNestedCall(data[1], c, hintFor(1))).toMatchObject({ name: 'transfer' })
  })
})

describe('decoding by selector from the saved library', () => {
  it('decodes a call and an event on an address that has no ABI of its own', async () => {
    const lib = parseAbi(['function deposit(uint256 assets, address receiver) returns (uint256)', 'event Deposited(address indexed who, uint256 assets)'])
    const input = encodeFunctionData({ abi: lib, functionName: 'deposit', args: [3n, USER] })
    const out = await decodeTx(
      { client: noProxy, sources: [], userAbi: () => undefined, lookup: async () => new Map(), library: () => lib as Abi },
      { chainId: 8453, to: VAULT, input, logs: [] },
    )
    expect(out.call).toMatchObject({ name: 'deposit', source: 'library' })
  })

  it('prefers the address own ABI, then the common ABI, over the library', async () => {
    const own = parseAbi(['function transfer(address to, uint256 amount) returns (bool)'])
    const input = encodeFunctionData({ abi: own, functionName: 'transfer', args: [USER, 1n] })
    const lib = parseAbi(['function transfer(address to, uint256 amount) returns (bool)'])
    const deps = { client: noProxy, sources: [], lookup: async () => new Map(), library: () => lib as Abi }
    const withOwn = await decodeTx({ ...deps, userAbi: () => own }, { chainId: 8453, to: TOKEN, input, logs: [] })
    expect(withOwn.call?.source).toBe('user')
    const without = await decodeTx({ ...deps, userAbi: () => undefined }, { chainId: 8453, to: TOKEN, input, logs: [] })
    expect(without.call?.source).toBe('built-in')
  })
})

describe('naming the ABI of a nested call', () => {
  const vaultSel = encodeFunctionData({ abi: vaultAbi, functionName: 'deposit', args: [1n, USER] })

  it('names the ABI chosen for the target, and the library ABI that matched by selector', () => {
    bindAbi(8453, VAULT, saveAbiRecord({ name: 'Vault ABI', abi: vaultAbi }))
    expect(decodeNestedCall(vaultSel, ctx(), VAULT)).toMatchObject({ source: 'user', abiName: 'Vault ABI' })
    const names = (selector: Hex) => (selector === vaultSel.slice(0, 10) ? 'Vault interface' : undefined)
    expect(decodeNestedCall(vaultSel, ctx({ library: vaultAbi, libraryName: names }))).toMatchObject({ source: 'library', abiName: 'Vault interface' })
    expect(decodeNestedCall(vaultSel, ctx({ library: vaultAbi }))?.abiName).toBeUndefined()
  })

  it('names the ABI that a transaction contract was resolved with', () => {
    const contracts = { [VAULT]: { abi: vaultAbi, source: 'user' as const, abiName: 'Chosen' } }
    expect(decodeNestedCall(vaultSel, ctx({ contracts }))).toMatchObject({ source: 'user', abiName: 'Chosen' })
  })
})
