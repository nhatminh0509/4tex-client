import { beforeEach, describe, expect, it, vi } from 'vitest'
import { encodeAbiParameters, encodeEventTopics, encodeFunctionData, getAddress, parseAbi, toEventSelector, type Abi, type AbiEvent, type Hex } from 'viem'
import { bindAbi, saveAbiRecord } from '../lib/abi-store'
import { libraryAbi, libraryAbiName } from './abi-library'
import { decodeTx } from './decode'
import type { ProxyClient } from './proxy'

const TARGET = getAddress('0x00000000000000000000000000000000000000d2')
const USER = getAddress('0x00000000000000000000000000000000000000aa')
const noProxy: ProxyClient = { getStorageAt: async () => undefined, readContract: async () => USER }
const bot = parseAbi(['function makeCalls(address[] targets, bytes[] data)']) as Abi
const vault = parseAbi(['function deposit(uint256 assets, address receiver) returns (uint256)']) as Abi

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

describe('libraryAbi', () => {
  const names = (chain: number) => libraryAbi(chain).map((i) => ('name' in i ? i.name : ''))

  it('merges every ABI in the library for every network, the ones aliased to a contract on that network first', () => {
    const vaultId = saveAbiRecord({ name: 'Vault', abi: vault })
    saveAbiRecord({ name: 'Bot', abi: bot })
    const otherId = saveAbiRecord({ name: 'Other', abi: parseAbi(['function other()']) as Abi })
    bindAbi(8453, TARGET, vaultId)
    bindAbi(1, TARGET, otherId)
    expect(names(8453)).toEqual(['deposit', 'makeCalls', 'other'])
    expect(names(1)).toEqual(['other', 'makeCalls', 'deposit'])
    expect(names(10)).toEqual(['makeCalls', 'other', 'deposit']) // nothing aliased there: by name
  })

  it('does not need an ABI to be aliased to a contract to decode by selector', () => {
    saveAbiRecord({ name: 'Bot', abi: bot })
    expect(names(8453)).toEqual(['makeCalls'])
  })

  it('picks up a change at once and reuses the same array until the next one', () => {
    const first = libraryAbi(8453)
    expect(libraryAbi(8453)).toBe(first)
    saveAbiRecord({ name: 'Bot', abi: bot })
    expect(libraryAbi(8453)).not.toBe(first)
    expect(libraryAbi(8453)).toHaveLength(1)
  })

  it('decodes a call to an address with no ABI of its own through the default library, on any network', async () => {
    saveAbiRecord({ name: 'Vault interface', abi: vault })
    const input = encodeFunctionData({ abi: vault, functionName: 'deposit', args: [9n, USER] })
    const out = await decodeTx(
      { client: noProxy, sources: [], userAbi: () => undefined, lookup: async () => new Map() },
      { chainId: 10, to: TARGET, input, logs: [] },
    )
    expect(out.call).toMatchObject({ name: 'deposit', source: 'library' })
  })
})

describe('naming the ABI that decoded', () => {
  const swapAbi = parseAbi(['function swap(uint256 a)', 'event Swapped(address indexed who, uint256 amount)']) as Abi
  const call = encodeFunctionData({ abi: swapAbi, functionName: 'swap', args: [5n] })
  const base = { client: noProxy, sources: [], lookup: async () => new Map() }

  it('knows which library ABI a selector comes from, the one aliased on that network first', () => {
    saveAbiRecord({ name: 'Another', abi: swapAbi })
    const zed = saveAbiRecord({ name: 'Zed', abi: swapAbi })
    const sel = call.slice(0, 10) as Hex
    expect(libraryAbiName(8453, sel)).toBe('Another')
    bindAbi(8453, USER, zed)
    expect(libraryAbiName(8453, sel)).toBe('Zed')
    expect(libraryAbiName(1, sel)).toBe('Another')
    expect(libraryAbiName(8453, sel.toUpperCase().replace('0X', '0x') as Hex)).toBe('Zed')
    expect(libraryAbiName(8453, '0xdeadbeef')).toBeUndefined()
    expect(libraryAbiName(8453, toEventSelector(swapAbi[1] as AbiEvent))).toBe('Zed')
  })

  it('names the ABI chosen for a contract on its call, and a library ABI on other contracts', async () => {
    bindAbi(8453, TARGET, saveAbiRecord({ name: 'Pair swap', abi: swapAbi }))
    const own = await decodeTx(base, { chainId: 8453, to: TARGET, input: call, logs: [] })
    expect(own.call).toMatchObject({ name: 'swap', source: 'user', abiName: 'Pair swap' })
    expect(own.contracts[TARGET]).toMatchObject({ source: 'user', abiName: 'Pair swap' })
    const other = await decodeTx(base, { chainId: 8453, to: USER, input: call, logs: [] })
    expect(other.call).toMatchObject({ name: 'swap', source: 'library', abiName: 'Pair swap', selector: call.slice(0, 10) })
  })

  it('names the ABI on an event matched by selector', async () => {
    saveAbiRecord({ name: 'Events', abi: swapAbi })
    const topics = encodeEventTopics({ abi: swapAbi, eventName: 'Swapped', args: { who: USER } }) as Hex[]
    const out = await decodeTx(base, {
      chainId: 8453, to: null, input: '0x',
      logs: [{ address: TARGET, topics, data: encodeAbiParameters([{ type: 'uint256' }], [7n]) }],
    })
    expect(out.logs[0].decoded).toMatchObject({ name: 'Swapped', source: 'library', abiName: 'Events', selector: topics[0] })
  })
})
