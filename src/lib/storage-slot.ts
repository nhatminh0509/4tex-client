import { concat, encodeAbiParameters, getAddress, hexToBigInt, isHex, keccak256, numberToHex, pad, stringToHex, type AbiParameter, type Address, type Hex } from 'viem'
import { BEACON_SLOT, IMPLEMENTATION_SLOT } from '../explorer/proxy'
import { parseArgs } from '../explorer/abi-args'

const TWO_256 = 2n ** 256n

/** The fixed slots of ERC-1967 proxies. */
export const ERC1967_SLOTS: readonly { id: string; label: string; slot: Hex }[] = [
  { id: 'implementation', label: 'Implementation', slot: IMPLEMENTATION_SLOT },
  { id: 'admin', label: 'Admin', slot: '0xb53127684a568b3173ae13b9f8a6016e243e63b6e8ee1178d6a717850b5d6103' },
  { id: 'beacon', label: 'Beacon', slot: BEACON_SLOT },
]

/** A slot number typed in decimal or 0x hex, as 32 bytes. Throws when it is neither or does not fit. */
export function slotOf(text: string): Hex {
  const value = text.trim()
  let n: bigint
  if (/^\d+$/.test(value)) n = BigInt(value)
  else if (isHex(value) && value.length > 2) n = hexToBigInt(value)
  else throw new Error('A slot is a number, in decimal or 0x hex.')
  if (n >= TWO_256) throw new Error('A slot is at most 32 bytes.')
  return numberToHex(n, { size: 32 })
}

/** One key of a mapping: its Solidity type and the value typed for it. */
export type MappingKey = { type: string; value: string }

/**
 * The slot of `mapping[key1][key2]…` whose declaration sits at `base`: each key gives keccak256(key . slot). Value
 * types are ABI-encoded to 32 bytes; `string` and `bytes` keys are hashed as their raw bytes, as Solidity does.
 */
export function mappingSlot(base: string, keys: readonly MappingKey[]): Hex {
  return keys.reduce<Hex>((slot, key, i) => {
    const param: AbiParameter = { name: `key ${i + 1}`, type: key.type.trim() }
    if (param.type === 'string') return keccak256(concat([stringToHex(key.value), slot]))
    const [value] = parseArgs([param], [key.value])
    if (param.type === 'bytes') return keccak256(concat([value as Hex, slot]))
    return keccak256(concat([encodeAbiParameters([param], [value]), slot]))
  }, slotOf(base))
}

/**
 * The slot of element `index` of a dynamic array declared at `base`, whose elements each take `slotsPerElement`
 * slots: keccak256(base) + index × slotsPerElement. Elements smaller than 32 bytes share slots; this gives the slot of
 * the first one only.
 */
export function arraySlot(base: string, index: string, slotsPerElement = '1'): Hex {
  const i = index.trim()
  const per = slotsPerElement.trim() || '1'
  if (!/^\d+$/.test(i)) throw new Error('The index is a whole number.')
  if (!/^\d+$/.test(per) || per === '0') throw new Error('The slots per element is a whole number above 0.')
  const start = hexToBigInt(keccak256(slotOf(base)))
  return numberToHex((start + BigInt(i) * BigInt(per)) % TWO_256, { size: 32 })
}

/** The root slot of an EIP-7201 namespace: keccak256(abi.encode(uint256(keccak256(id)) - 1)) & ~0xff. */
export function erc7201Slot(id: string): Hex {
  const inner = hexToBigInt(keccak256(stringToHex(id))) - 1n
  const outer = hexToBigInt(keccak256(numberToHex(inner, { size: 32 })))
  return numberToHex(outer & ~0xffn, { size: 32 })
}

/** A slot's value read three ways: as hex, as an unsigned number, and as an address when only its low 20 bytes are set. */
export function slotValueViews(value: Hex): { hex: Hex; uint: string; address?: Address } {
  const hex = pad(value, { size: 32 })
  const n = hexToBigInt(hex)
  const address = n !== 0n && n < 2n ** 160n ? getAddress(`0x${hex.slice(26)}`) : undefined
  return { hex, uint: n.toString(), address }
}
