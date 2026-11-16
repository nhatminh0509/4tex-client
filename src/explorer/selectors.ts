import { toEventSelector, toFunctionSelector, type Abi, type AbiEvent, type AbiFunction, type Hex } from 'viem'

/**
 * The selector an ABI item is matched by: 4 bytes for a function or an error, topic0 for an event (lowercase).
 * Undefined for other items and for an item that cannot be hashed (saved ABIs are not trusted).
 */
export function itemSelector(item: Abi[number]): Hex | undefined {
  try {
    if (item.type === 'function' || item.type === 'error') {
      return toFunctionSelector({ ...item, type: 'function', outputs: [], stateMutability: 'pure' } as AbiFunction).toLowerCase() as Hex
    }
    if (item.type === 'event') return toEventSelector(item as AbiEvent).toLowerCase() as Hex
  } catch {
    // Malformed item.
  }
  return undefined
}
