import { describe, expect, it } from 'vitest'
import { pad, type Address, type Hex } from 'viem'
import { BEACON_SLOT, IMPLEMENTATION_SLOT, ZEPPELINOS_SLOT, readProxyImplementation, type ProxyClient } from './proxy'

const PROXY: Address = '0x1111111111111111111111111111111111111111'
const IMPL: Address = '0x2222222222222222222222222222222222222222'
const BEACON: Address = '0x3333333333333333333333333333333333333333'

function client(slots: Record<Hex, Address>, beaconImpl?: Address): ProxyClient & { blocks: (bigint | undefined)[] } {
  const blocks: (bigint | undefined)[] = []
  return {
    blocks,
    getStorageAt: async ({ slot, blockNumber }) => {
      blocks.push(blockNumber)
      return slots[slot] ? pad(slots[slot]) : pad('0x0')
    },
    readContract: async () => {
      if (!beaconImpl) throw new Error('no beacon')
      return beaconImpl
    },
  }
}

describe('readProxyImplementation', () => {
  it('reads the EIP-1967 implementation slot at the given block', async () => {
    const c = client({ [IMPLEMENTATION_SLOT]: IMPL })
    expect(await readProxyImplementation(c, PROXY, 123n)).toBe(IMPL)
    expect(c.blocks.every((b) => b === 123n)).toBe(true)
  })

  it('follows an EIP-1967 beacon', async () => {
    expect(await readProxyImplementation(client({ [BEACON_SLOT]: BEACON }, IMPL), PROXY)).toBe(IMPL)
  })

  it('reads the ZeppelinOS slot used by older proxies such as USDC', async () => {
    expect(ZEPPELINOS_SLOT).toBe('0x7050c9e0f4ca769c69bd3a8ef740bc37934f8e2c036e5a723fd8ee048ed3f8c3')
    expect(await readProxyImplementation(client({ [ZEPPELINOS_SLOT]: IMPL }), PROXY)).toBe(IMPL)
  })

  it('returns undefined for a plain contract, and throws when no slot could be read', async () => {
    expect(await readProxyImplementation(client({}), PROXY)).toBeUndefined()
    const failing: ProxyClient = { getStorageAt: async () => { throw new Error('missing trie node') }, readContract: async () => IMPL }
    await expect(readProxyImplementation(failing, PROXY)).rejects.toThrow('missing trie node')
  })
})
