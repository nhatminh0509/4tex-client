import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getAddress, parseAbi } from 'viem'
import type { AbiSource, ScanFetcher } from './abi-sources'
import { lookupContractName, type NameClient } from './contract-name-lookup'
import { nameLabel, readName } from './contract-names'
import type { ProxyClient } from './proxy'
import { clearAbiCache, resolveAbi } from './resolve-abi'

const A = getAddress('0x00000000000000000000000000000000000000aa')
const IMPL = getAddress('0x00000000000000000000000000000000000000bb')
const abi = parseAbi(['function a()'])

const source = (fetch: ScanFetcher) => [{ name: 'sourcify' as AbiSource, fetch: vi.fn(fetch) }]
const token = (name: string | Error): NameClient => ({ readContract: vi.fn(async () => { if (name instanceof Error) throw name; return name }) })

beforeEach(() => {
  clearAbiCache()
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() { return data.size },
  })
})

describe('lookupContractName', () => {
  it('takes the name from the explorer that has the contract, and caches it so a second lookup asks nobody', async () => {
    const sources = source(async () => ({ abi, implementations: [], name: 'Vault' }))
    const client = token('unused')
    expect(nameLabel(await lookupContractName(client, 8453, A, sources))).toBe('Vault')
    clearAbiCache()
    expect(nameLabel(await lookupContractName(client, 8453, A, sources))).toBe('Vault')
    expect(sources[0].fetch).toHaveBeenCalledTimes(1)
    expect(client.readContract).not.toHaveBeenCalled()
    expect(readName(8453, A)).toMatchObject({ name: 'Vault', source: 'sourcify' })
  })

  it('falls back to the name of an unverified ERC-20, and remembers it', async () => {
    const sources = source(async () => undefined)
    const client = token('USD Coin')
    const rec = await lookupContractName(client, 8453, A, sources)
    expect(rec).toMatchObject({ name: 'USD Coin', source: 'token' })
    await lookupContractName(client, 8453, A, sources)
    expect(client.readContract).toHaveBeenCalledTimes(1)
  })

  it('remembers that nothing was found, so the same address is not asked again', async () => {
    const sources = source(async () => undefined)
    const client = token(new Error('execution reverted'))
    expect(await lookupContractName(client, 8453, A, sources)).toMatchObject({ tokenChecked: true })
    expect(nameLabel(readName(8453, A))).toBeUndefined()
    await lookupContractName(client, 8453, A, sources)
    expect(sources[0].fetch).toHaveBeenCalledTimes(1)
    expect(client.readContract).toHaveBeenCalledTimes(1)
  })

  it('does not remember "no name" when the explorers failed to answer', async () => {
    let fail = true
    const sources = source(async () => { if (fail) throw new Error('HTTP 429'); return { abi, implementations: [], name: 'Vault' } })
    const client = token(new Error('execution reverted'))
    await lookupContractName(client, 8453, A, sources)
    expect(readName(8453, A)).toBeUndefined()
    fail = false
    expect(nameLabel(await lookupContractName(client, 8453, A, sources))).toBe('Vault')
  })

  it('works without a client (no token fallback)', async () => {
    expect(await lookupContractName(undefined, 8453, A, source(async () => undefined))).toMatchObject({ tokenChecked: true })
  })
})

describe('names learned while resolving ABIs', () => {
  const noProxy: ProxyClient = { getStorageAt: async () => undefined, readContract: async () => A }

  it('records a proxy with its implementation name, and the implementation itself', async () => {
    const sources = source(async (_c, address) => address === A
      ? { abi, implementations: [IMPL], name: 'FiatTokenProxy', implementationName: 'FiatTokenV2_2' }
      : { abi, implementations: [], name: 'FiatTokenV2_2' })
    const r = await resolveAbi({ client: noProxy, sources, userAbi: () => undefined }, 8453, A)
    expect(r).toMatchObject({ name: 'FiatTokenProxy', implementationName: 'FiatTokenV2_2' })
    await new Promise((res) => setTimeout(res, 0))
    expect(nameLabel(readName(8453, A))).toBe('FiatTokenProxy → FiatTokenV2_2')
    expect(nameLabel(readName(8453, IMPL))).toBe('FiatTokenV2_2')
  })

  it('labels a proxy no explorer knows by the implementation found in its storage slot', async () => {
    const getStorageAt: ProxyClient['getStorageAt'] = async ({ slot }) => (slot.startsWith('0x3608') ? `0x000000000000000000000000${IMPL.slice(2)}` : undefined)
    const sources = source(async (_c, address) => (address === IMPL ? { abi, implementations: [], name: 'VaultV2' } : undefined))
    await resolveAbi({ client: { getStorageAt, readContract: async () => A }, sources, userAbi: () => undefined }, 8453, A)
    expect(nameLabel(readName(8453, A))).toBe('Proxy → VaultV2')
  })
})
