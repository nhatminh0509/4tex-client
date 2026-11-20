import type { Abi, Hex } from 'viem'
import { selectorIndex } from './decode'

/**
 * The name of the function a 4-byte selector belongs to, looked up in the given ABIs in order. Undefined when none
 * of them has the selector.
 */
export function functionNameBySelector(abis: readonly (Abi | undefined)[], selector: Hex): string | undefined {
  const wanted = selector.toLowerCase() as Hex
  for (const abi of abis) {
    const fn = abi ? selectorIndex(abi).functions.get(wanted)?.[0] : undefined
    if (fn) return fn.name
  }
  return undefined
}
