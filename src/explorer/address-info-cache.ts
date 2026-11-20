import type { Address } from 'viem'
import { fromJson, toJson } from '../lib/json-bigint'

// The balance, nonce and code of an address, as the address page reads them, kept in this browser with the time
// they were read. T is the shape the page stores.
export type SavedAddressInfo<T> = { savedAt: number; data: T }

const keyOf = (chainId: number, address: Address) => `4tex:address-info:${chainId}:${address.toLowerCase()}`

/** The saved info of an address, or undefined when none is saved or the storage is blocked or damaged. */
export function loadAddressInfo<T>(chainId: number, address: Address): SavedAddressInfo<T> | undefined {
  try {
    const text = localStorage.getItem(keyOf(chainId, address))
    if (!text) return undefined
    const saved = fromJson<Partial<SavedAddressInfo<T>>>(text)
    return typeof saved.savedAt === 'number' && saved.data !== undefined ? { savedAt: saved.savedAt, data: saved.data } : undefined
  } catch {
    return undefined
  }
}

/** Removes the saved info of an address, so the next view reads it again. */
export function clearAddressInfo(chainId: number, address: Address) {
  try {
    localStorage.removeItem(keyOf(chainId, address))
  } catch {
    // Nothing to clear when the storage is blocked.
  }
}

/** Saves the info; a full or blocked storage just means it is read again on the next visit. */
export function saveAddressInfo<T>(chainId: number, address: Address, data: T, savedAt: number) {
  try {
    localStorage.setItem(keyOf(chainId, address), toJson({ savedAt, data } satisfies SavedAddressInfo<T>))
  } catch {
    // Nothing to do: the info is read again on the next visit.
  }
}
