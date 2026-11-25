import { describe, expect, it } from 'vitest'
import { zeroAddress } from 'viem'
import { poolIdOf } from '../v4/pool-key'
import { sortAddresses, splitAddresses, v3PoolAddress, v4PoolKey } from './pool-address'

// Ethereum mainnet: the USDC/WETH 0.05% pool, which is at this address on-chain.
const V3_FACTORY = '0x1F98431c8aD98523631AE4a59f267346ea31F984'
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2'
const USDC_WETH_005 = '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640'

// Base ETH/USDC 0.05% pool, the same key as the one in pool-key.test.ts.
const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const BASE_ETH_USDC_ID = '0x96d4b53a38337a5733179751781178a2613306063c511b78cd02684739288c0a'

describe('splitAddresses', () => {
  it('splits on spaces, commas, semicolons and line breaks', () => {
    expect(splitAddresses(`${USDC}, ${WETH};\n  ${zeroAddress}\t`)).toEqual([USDC, WETH, zeroAddress])
    expect(splitAddresses('  \n ')).toEqual([])
  })
})

describe('sortAddresses', () => {
  it('orders addresses numerically and checksums them', () => {
    expect(sortAddresses([WETH, USDC])).toEqual([USDC, WETH])
    expect(sortAddresses([USDC.toLowerCase(), zeroAddress])).toEqual([zeroAddress, USDC])
  })
})

describe('v3PoolAddress', () => {
  it('computes the on-chain address of a known pool, whatever the token order', () => {
    expect(v3PoolAddress(V3_FACTORY, USDC, WETH, 500)).toBe(USDC_WETH_005)
    expect(v3PoolAddress(V3_FACTORY, WETH, USDC, 500)).toBe(USDC_WETH_005)
  })

  it('gives another pool for another fee', () => {
    expect(v3PoolAddress(V3_FACTORY, USDC, WETH, 3000)).not.toBe(USDC_WETH_005)
  })

  it('refuses two equal tokens', () => {
    expect(() => v3PoolAddress(V3_FACTORY, USDC, USDC.toLowerCase() as typeof USDC, 500)).toThrow('The two tokens must be different')
  })
})

describe('v4PoolKey', () => {
  it('puts the lower currency first and gives the PoolId of the pool', () => {
    const key = v4PoolKey(BASE_USDC, zeroAddress, 500, 10, zeroAddress)
    expect(key.currency0).toBe(zeroAddress)
    expect(key.currency1).toBe(BASE_USDC)
    expect(poolIdOf(key)).toBe(BASE_ETH_USDC_ID)
  })
})
