import { describe, expect, it } from 'vitest'
import { getAddress } from 'viem'
import { V4_CHAINS, getV4Chain } from './chains'

describe('V4_CHAINS', () => {
  it('lists the 22 supported chains with unique ids', () => {
    const ids = V4_CHAINS.map((c) => c.chain.id)
    expect(ids).toHaveLength(22)
    expect(new Set(ids).size).toBe(22)
    expect(ids).not.toContain(420120000)
    expect(ids).not.toContain(420120001)
  })

  it('has checksummed contract addresses for every chain', () => {
    for (const c of V4_CHAINS) {
      for (const key of ['poolManager', 'positionManager', 'stateView', 'quoter', 'universalRouter', 'permit2'] as const) {
        expect(getAddress(c[key]), `${c.chain.name}.${key}`).toBe(c[key])
      }
      expect(c.permit2).toBe('0x000000000022D473030F116dDEE9F6B43aC78BA3')
      expect(c.poolManagerDeployBlock >= 0n).toBe(true)
    }
  })

  it('has v2/v3 contracts exactly on the chains Uniswap documents, all checksummed', () => {
    const withV2 = V4_CHAINS.filter((c) => c.v2Factory).map((c) => c.chain.id).sort((a, b) => a - b)
    const withV3 = V4_CHAINS.filter((c) => c.v3Factory).map((c) => c.chain.id).sort((a, b) => a - b)
    // Sepolia is excluded: its router uses a different v2 factory than the one in Uniswap's docs.
    expect(withV2).toEqual([1, 10, 56, 130, 137, 143, 196, 480, 4217, 4326, 4663, 8453, 42161, 43114, 7777777])
    expect(withV3).toEqual([1, 10, 56, 130, 137, 143, 196, 480, 1301, 4217, 4326, 4663, 8453, 42161, 42220, 43114, 84532, 421614, 7777777, 11155111])
    for (const c of V4_CHAINS) {
      expect(getAddress(c.wrappedNative)).toBe(c.wrappedNative)
      if (c.v3Factory) expect(c.v3QuoterV2, `${c.chain.name} QuoterV2`).toBeDefined()
      for (const a of [c.v2Factory, c.v3Factory, c.v3QuoterV2]) if (a) expect(getAddress(a)).toBe(a)
    }
    expect(V4_CHAINS.filter((c) => c.nativeWrap === false).map((c) => c.chain.id)).toEqual([42220, 4217])
  })

  it('uses the original Universal Router on Base', () => {
    expect(getV4Chain(8453).universalRouter).toBe('0x6fF5693b99212Da76ad316178A184AB56D299b43')
  })

  it('throws for an unsupported chain', () => {
    expect(() => getV4Chain(999999)).toThrow(/not configured/)
  })
})
