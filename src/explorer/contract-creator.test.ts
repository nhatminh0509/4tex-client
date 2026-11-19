import { afterEach, describe, expect, it, vi } from 'vitest'
import { getAddress, type Address } from 'viem'
import { contractCreator, sourcifyCreator, type ContractCreator } from './contract-creator'
import { DEFAULT_TRACE_RPCS, fetchDefaultTrace, type TraceClient } from './trace'

const NFT = getAddress('0x7c5f5a4bbd8fd63184577525326123b519429bdc')
const DEPLOYER = getAddress('0x2179a60856e37dfeaaca0ab043b931fe224b27b6')
const TX = `0x${'19'.repeat(32)}` as const

afterEach(() => vi.unstubAllGlobals())

describe('sourcifyCreator', () => {
  it("reads the deployer and transaction from Sourcify's deployment record", async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ deployment: { deployer: DEPLOYER.toLowerCase(), transactionHash: TX, blockNumber: '1' } }))))
    expect(await sourcifyCreator(8453, NFT)).toEqual({ creator: DEPLOYER, tx: TX, source: 'Sourcify' })
  })

  it('knows nothing about a contract Sourcify has not verified (404)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
    expect(await sourcifyCreator(8453, NFT)).toBeUndefined()
  })
})

describe('contractCreator', () => {
  const found = (source: string) => async (): Promise<ContractCreator> => ({ creator: DEPLOYER, source })
  const none = async () => undefined
  const fails = async (): Promise<ContractCreator | undefined> => { throw new Error('HTTP 503') }
  const slow = (source: string) => () => new Promise<ContractCreator>((r) => setTimeout(() => r({ creator: DEPLOYER, source }), 50))

  it('takes the first source that knows the creator, without waiting for a slower one', async () => {
    expect((await contractCreator(8453, NFT, undefined, [slow('Blockscout'), found('Sourcify')]))?.source).toBe('Sourcify')
  })

  it('uses another source when one does not know the contract or fails', async () => {
    expect((await contractCreator(8453, NFT, undefined, [none, found('Blockscout')]))?.source).toBe('Blockscout')
    expect((await contractCreator(8453, NFT, undefined, [fails, found('Blockscout')]))?.source).toBe('Blockscout')
  })

  it('is undefined when every source answered that it does not know', async () => {
    expect(await contractCreator(8453, NFT, undefined, [none, none])).toBeUndefined()
  })

  it('throws when nobody knew and a source failed, so the page can say it was not answered', async () => {
    await expect(contractCreator(8453, NFT, undefined, [none, fails])).rejects.toThrow('HTTP 503')
  })
})

describe('fetchDefaultTrace', () => {
  const HASH = `0x${'ab'.repeat(32)}` as const
  const frame = { type: 'CALL', from: DEPLOYER, to: NFT as Address, input: '0x' as const }

  it('has a default trace RPC for Base only', () => {
    expect(Object.keys(DEFAULT_TRACE_RPCS)).toEqual(['8453'])
  })

  it('returns the trace and the RPC host that gave it', async () => {
    const clientFor = vi.fn((): TraceClient => ({ request: async () => frame }))
    expect(await fetchDefaultTrace(8453, HASH, clientFor)).toEqual({ root: frame, source: 'base.drpc.org' })
    expect(clientFor).toHaveBeenCalledWith('https://base.drpc.org')
  })

  it('is undefined on a chain without a default trace RPC, without any request', async () => {
    const clientFor = vi.fn()
    expect(await fetchDefaultTrace(1, HASH, clientFor)).toBeUndefined()
    expect(clientFor).not.toHaveBeenCalled()
  })

  it('is undefined when the RPC cannot trace', async () => {
    const refusing: TraceClient = { request: async () => { throw new Error('the method debug_traceTransaction does not exist/is not available') } }
    expect(await fetchDefaultTrace(8453, `0x${'cd'.repeat(32)}`, () => refusing)).toBeUndefined()
  })
})
