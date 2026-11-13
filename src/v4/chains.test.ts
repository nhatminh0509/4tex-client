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

  it('uses the original Universal Router on Base', () => {
    expect(getV4Chain(8453).universalRouter).toBe('0x6fF5693b99212Da76ad316178A184AB56D299b43')
  })

  it('throws for an unsupported chain', () => {
    expect(() => getV4Chain(999999)).toThrow(/not configured/)
  })
})
