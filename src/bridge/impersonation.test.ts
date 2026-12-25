import { afterEach, describe, expect, it, vi } from 'vitest'
import { stringToHex, type Address } from 'viem'
import { forwardRequest } from './forward'
import { createImpersonatedWallet, type ImpersonationDeps, type SimulationEntry } from './impersonation'
import type { SimClient } from './simulate'

const ADDRESS = '0x00000000000000000000000000000000000000Aa' as Address
const TO = '0x00000000000000000000000000000000000000bb'
const SESSION = { chainIds: [8453] }

function deps(call: SimClient['call'] = async () => ({ data: '0x' })) {
  const recorded: Omit<SimulationEntry, 'id' | 'at'>[] = []
  const d: ImpersonationDeps = {
    client: () => ({ call, estimateGas: async () => 50000n }),
    simulateBatch: async (_chainId, _from, txs) => txs.map(() => ({ status: 'success', returnData: '0x' })),
    nameCall: async () => 'transfer(address,uint256)',
    nativeSymbol: () => 'ETH',
    record: (e) => recorded.push(e),
  }
  return { d, recorded }
}

const req = (method: string, params?: unknown) => ({ method, params, chainId: 'eip155:8453' })

describe('impersonated wallet', () => {
  it('shows the dapp the impersonated address and chain', async () => {
    const { d } = deps()
    const wallet = createImpersonatedWallet(ADDRESS, 8453, d)
    expect(await forwardRequest(req('eth_accounts'), SESSION, async () => wallet)).toEqual({ result: [ADDRESS] })
    expect(await forwardRequest(req('eth_chainId'), SESSION, async () => wallet)).toEqual({ result: '0x2105' })
  })

  it('simulates a batch together, records it in order, and names the first transaction that would fail', async () => {
    const { d, recorded } = deps()
    const wallet = createImpersonatedWallet(ADDRESS, 8453, {
      ...d,
      simulateBatch: async () => [{ status: 'success', returnData: '0x' }, { status: 'reverted', reason: 'NoAllowance()' }],
    })
    await expect(wallet.batch!([{ from: ADDRESS, to: TO }, { from: ADDRESS, to: TO, value: '0x1' }])).rejects.toMatchObject({
      code: 4001, message: expect.stringContaining('transaction 2 of 2 would fail: NoAllowance()'),
    })
    // The log puts each new entry on top, so the first transaction is recorded last.
    expect(recorded.map((r) => r.step)).toEqual([{ index: 1, total: 2 }, { index: 0, total: 2 }])
    expect(recorded.map((r) => r.outcome.status)).toEqual(['reverted', 'success'])
  })

  it('simulates a transaction instead of sending it, records the outcome, and tells the dapp', async () => {
    const { d, recorded } = deps(async () => ({ data: '0x01' }))
    const wallet = createImpersonatedWallet(ADDRESS, 8453, d)
    const outcome = await forwardRequest(req('eth_sendTransaction', [{ from: ADDRESS, to: TO, data: '0xa9059cbb' + '00'.repeat(64) }]), SESSION, async () => wallet)
    expect(outcome).toMatchObject({ error: { code: 4001 } })
    expect('error' in outcome && outcome.error.message).toContain('it would succeed')
    expect(recorded).toEqual([expect.objectContaining({
      address: ADDRESS,
      chainId: 8453,
      method: 'eth_sendTransaction',
      functionName: 'transfer(address,uint256)',
      outcome: { status: 'success', returnData: '0x01', gas: 50000n },
    })])
    expect(recorded[0].description.title).toBe('Send a transaction')
  })

  it('tells the dapp why a simulated transaction would fail', async () => {
    const { d, recorded } = deps(async () => { throw new Error('fetch failed') })
    const wallet = createImpersonatedWallet(ADDRESS, 8453, d)
    const outcome = await forwardRequest(req('eth_sendTransaction', [{ from: ADDRESS, to: TO }]), SESSION, async () => wallet)
    expect('error' in outcome && outcome.error.message).toContain('it would fail: fetch failed')
    expect(recorded[0].functionName).toBeUndefined()
  })

  it('refuses to sign, but records what was asked', async () => {
    const { d, recorded } = deps()
    const wallet = createImpersonatedWallet(ADDRESS, 8453, d)
    const outcome = await forwardRequest(req('personal_sign', [stringToHex('hello'), ADDRESS]), SESSION, async () => wallet)
    expect(outcome).toEqual({ error: { code: 4001, message: 'The bridge is impersonating this address and cannot sign for it.' } })
    expect(recorded).toEqual([expect.objectContaining({ method: 'personal_sign', outcome: { status: 'signature-refused' } })])
    expect(recorded[0].description.rows).toContainEqual(['Message', 'hello'])
  })

  it('keeps the bridge checks: another account or another chain never reaches the simulation', async () => {
    const { d, recorded } = deps()
    const wallet = createImpersonatedWallet(ADDRESS, 1, d)
    expect(await forwardRequest(req('eth_sendTransaction', [{ from: ADDRESS, to: TO }]), { chainIds: [1, 8453] }, async () => wallet))
      .toMatchObject({ error: { code: 4901 } })
    const onBase = createImpersonatedWallet(ADDRESS, 8453, d)
    expect(await forwardRequest(req('eth_sendTransaction', [{ from: TO, to: TO }]), SESSION, async () => onBase))
      .toMatchObject({ error: { code: 4100 } })
    expect(recorded).toEqual([])
  })
})

describe('impersonated address', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('is remembered in this browser, checksummed, and cleared when stopped', async () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    })
    const first = await import('./impersonation')
    expect(first.getImpersonatedAddress()).toBeUndefined()
    let changes = 0
    first.subscribeImpersonation(() => { changes++ })
    first.setImpersonatedAddress(ADDRESS.toLowerCase() as Address)
    expect(first.getImpersonatedAddress()).toBe('0x00000000000000000000000000000000000000AA')
    expect(changes).toBe(1)

    vi.resetModules()
    const reloaded = await import('./impersonation')
    expect(reloaded.getImpersonatedAddress()).toBe('0x00000000000000000000000000000000000000AA')
    reloaded.setImpersonatedAddress(undefined)
    expect(data.size).toBe(0)
  })
})
