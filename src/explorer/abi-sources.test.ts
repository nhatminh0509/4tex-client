import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseAbi, type Address } from 'viem'
import { cleanName, etherscanFetcher, fromBlockscout, fromSourcify } from './abi-sources'

const A: Address = '0x1111111111111111111111111111111111111111'
const IMPL: Address = '0x2222222222222222222222222222222222222222'
const abi = parseAbi(['function a()'])
const respond = (body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body))))

afterEach(() => vi.unstubAllGlobals())

describe('contract names from the explorers', () => {
  it('Sourcify: the compilation name, and the implementation name of a proxy', async () => {
    respond({ abi, compilation: { name: 'FiatTokenProxy' }, proxyResolution: { isProxy: true, implementations: [{ address: IMPL, name: 'FiatTokenV2_2' }] } })
    expect(await fromSourcify(8453, A)).toEqual({ abi, implementations: [IMPL], name: 'FiatTokenProxy', implementationName: 'FiatTokenV2_2' })
    expect(vi.mocked(fetch).mock.calls[0][0]).toContain('fields=abi,proxyResolution,compilation')
  })

  it('Blockscout: the contract name, and the implementation name', async () => {
    respond({ abi, name: 'FiatTokenProxy', implementations: [{ address_hash: IMPL, name: 'FiatTokenV2_2' }] })
    expect(await fromBlockscout(8453, A)).toEqual({ abi, implementations: [IMPL], name: 'FiatTokenProxy', implementationName: 'FiatTokenV2_2' })
  })

  it('Etherscan: ContractName', async () => {
    respond({ status: '1', result: [{ ABI: JSON.stringify(abi), ContractName: 'Vault', Implementation: '' }] })
    expect(await etherscanFetcher('k')(1, A)).toEqual({ abi, implementations: [], name: 'Vault' })
  })

  it('leaves the name out when the explorer gives none', async () => {
    respond({ abi })
    expect(await fromSourcify(8453, A)).toMatchObject({ name: undefined, implementationName: undefined })
  })
})

describe('cleanName', () => {
  it('keeps plain text only, bounded in length', () => {
    expect(cleanName('  Vault  ')).toBe('Vault')
    expect(cleanName('Bad\u0000Na\nme\u007f')).toBe('BadName')
    expect(cleanName('x'.repeat(200))).toHaveLength(80)
    expect(cleanName('   ')).toBeUndefined()
    expect(cleanName(42)).toBeUndefined()
    expect(cleanName(undefined)).toBeUndefined()
    expect(cleanName('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>') // rendered as text, never as markup
  })
})
