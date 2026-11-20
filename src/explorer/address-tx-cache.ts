import type { InfiniteData } from '@tanstack/react-query'
import type { Address } from 'viem'
import type { AddressTxPage } from './address-txs'
import type { CallNode } from './call-tree'

// The address's transaction pages as the list query holds them, kept in this browser so a reload shows them at once.
export type AddressTxData = InfiniteData<AddressTxPage | undefined, Record<string, string> | undefined>
export type SavedAddressTxs = { savedAt: number; data: AddressTxData }

import { fromJson, toJson } from '../lib/json-bigint'

const keyOf = (chainId: number, address: Address) => `4tex:address-txs:${chainId}:${address.toLowerCase()}`

export function encodeSaved(saved: SavedAddressTxs): string {
  return toJson(saved)
}

export function decodeSaved(text: string): SavedAddressTxs | undefined {
  const parsed = fromJson<Partial<SavedAddressTxs>>(text)
  if (typeof parsed.savedAt !== 'number' || !parsed.data || !Array.isArray(parsed.data.pages) || !Array.isArray(parsed.data.pageParams)) return undefined
  // JSON turns an undefined array entry into null: the first page has no cursor and a missing page has no rows.
  const pages = parsed.data.pages.map((page) => page ?? undefined)
  const pageParams = parsed.data.pageParams.map((param) => param ?? undefined)
  return { savedAt: parsed.savedAt, data: { pages, pageParams } }
}

/** The saved pages of an address, or undefined when none is saved or the storage is blocked or damaged. */
export function loadAddressTxs(chainId: number, address: Address): SavedAddressTxs | undefined {
  try {
    const text = localStorage.getItem(keyOf(chainId, address))
    return text ? decodeSaved(text) : undefined
  } catch {
    return undefined
  }
}

// The call trees (method names) of an address's transactions, by transaction hash. A mined transaction's input never
// changes, so a complete tree is kept with the page and is not read again.
export type SavedMethods = Record<string, CallNode>

const methodsKeyOf = (chainId: number, address: Address) => `4tex:address-tx-methods:${chainId}:${address.toLowerCase()}`

export function loadAddressMethods(chainId: number, address: Address): SavedMethods {
  try {
    const text = localStorage.getItem(methodsKeyOf(chainId, address))
    return text ? (JSON.parse(text) as SavedMethods) : {}
  } catch {
    return {}
  }
}

export function saveAddressMethods(chainId: number, address: Address, methods: SavedMethods) {
  try {
    localStorage.setItem(methodsKeyOf(chainId, address), JSON.stringify(methods))
  } catch {
    // Nothing to do: the methods are read again on the next visit.
  }
}

/** Removes the saved pages and methods of an address, so the next view reads them again. */
export function clearAddressTxs(chainId: number, address: Address) {
  try {
    localStorage.removeItem(keyOf(chainId, address))
    localStorage.removeItem(methodsKeyOf(chainId, address))
  } catch {
    // Nothing to clear when the storage is blocked.
  }
}

/** Saves the pages; a full or blocked storage just means the list is fetched again on the next visit. */
export function saveAddressTxs(chainId: number, address: Address, data: AddressTxData, savedAt: number) {
  try {
    localStorage.setItem(keyOf(chainId, address), encodeSaved({ savedAt, data }))
  } catch {
    // Nothing to do: the list still works from the network.
  }
}
