import { getAddress, keccak256, parseAbi, sliceHex, toHex, zeroAddress, type Address, type Hex } from 'viem'

// EIP-1967 slots, and the older ZeppelinOS slot used by e.g. Circle's FiatTokenProxy (USDC).
export const IMPLEMENTATION_SLOT: Hex = '0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc'
export const BEACON_SLOT: Hex = '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50'
export const ZEPPELINOS_SLOT: Hex = keccak256(toHex('org.zeppelinos.proxy.implementation'))

const beaconAbi = parseAbi(['function implementation() view returns (address)'])

/** The subset of a viem public client this module needs (keeps tests free of a real client). */
export type ProxyClient = {
  getStorageAt(args: { address: Address; slot: Hex; blockNumber?: bigint }): Promise<Hex | undefined>
  readContract(args: { address: Address; abi: typeof beaconAbi; functionName: 'implementation'; blockNumber?: bigint }): Promise<Address>
}

const slotAddress = (value: Hex | undefined): Address | undefined => {
  if (!value || value === '0x' || BigInt(value) === 0n) return undefined
  const a = getAddress(sliceHex(value, 12, 32))
  return a === zeroAddress ? undefined : a
}

/**
 * Implementation behind a proxy, read from the EIP-1967 implementation slot, the EIP-1967 beacon, or the
 * ZeppelinOS slot. Reads at `blockNumber` when given; undefined when the contract is not such a proxy.
 * Throws when every slot read failed (for example an RPC without state at that block), so the caller can
 * tell "not a proxy" from "could not read".
 */
export async function readProxyImplementation(client: ProxyClient, address: Address, blockNumber?: bigint): Promise<Address | undefined> {
  const results = await Promise.allSettled([IMPLEMENTATION_SLOT, BEACON_SLOT, ZEPPELINOS_SLOT].map((slot) => client.getStorageAt({ address, slot, blockNumber })))
  if (results.every((r) => r.status === 'rejected')) throw (results[0] as PromiseRejectedResult).reason
  const [impl, beacon, zos] = results.map((r) => (r.status === 'fulfilled' ? slotAddress(r.value) : undefined))
  if (impl) return impl
  if (beacon) {
    try {
      return getAddress(await client.readContract({ address: beacon, abi: beaconAbi, functionName: 'implementation', blockNumber }))
    } catch {
      return undefined
    }
  }
  return zos
}
