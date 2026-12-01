import { useSyncExternalStore } from 'react'
import type { Hex } from 'viem'

// Transport between the shared (global) data and a Google Sheet. The sheet is read and written through a Google Apps
// Script web app (see scripts/address-book-sheet.gs), so the browser needs no Google sign-in. Reads are open; every
// write needs the sheet token, which the user types for each change (see sheet-token.ts) and which is not kept.
//   VITE_ADDRESS_BOOK_SHEET_URL  the web app URL (ends in /exec). Without it, everything stays in this browser.
//
// The script is a generic store of tabs (rows keyed by each tab's header), so every rule about the data lives here:
// what each tab holds, how its cells are written and read back, and which rows a change touches. A new kind of shared
// data is a new tab used from this file, with no change to the script.

/** One saved address as the sheet holds it. `slot` is the highlight color; a row with neither label nor slot is removed. */
export type SheetRow = { address: string; label?: string; slot?: number; chains?: number[] }

const SHEET_URL = (import.meta.env.VITE_ADDRESS_BOOK_SHEET_URL as string | undefined)?.trim() ?? ''

export const sheetEnabled = SHEET_URL !== ''

const TIMEOUT_MS = 15_000

/** Keeps the rows the sheet sent that have the right shape; anything else is dropped rather than shown. */
export function parseRows(payload: unknown): SheetRow[] {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { rows?: unknown }).rows)) {
    throw new Error(errorOf(payload) ?? 'The address book sheet sent an unexpected answer.')
  }
  const out: SheetRow[] = []
  for (const r of (payload as { rows: unknown[] }).rows) {
    if (!r || typeof r !== 'object') continue
    const row = r as Record<string, unknown>
    if (typeof row.address !== 'string' || !/^0x[0-9a-f]{40}$/i.test(row.address)) continue
    const item: SheetRow = { address: row.address.toLowerCase() }
    if (typeof row.label === 'string' && row.label.trim()) item.label = row.label.trim()
    if (typeof row.slot === 'number' && Number.isInteger(row.slot) && row.slot >= 0) item.slot = row.slot
    if (Array.isArray(row.chains)) {
      const chains = [...new Set(row.chains.filter((c): c is number => typeof c === 'number' && Number.isInteger(c) && c > 0))]
      if (chains.length) item.chains = chains
    }
    if (item.label === undefined && item.slot === undefined) continue
    out.push(item)
  }
  return out
}

const errorOf = (payload: unknown): string | undefined => {
  const e = (payload as { error?: unknown } | null)?.error
  return typeof e === 'string' ? e : undefined
}

async function call(init: RequestInit & { url: string }): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(init.url, { ...init, signal: controller.signal })
    if (!res.ok) throw new Error(`The address book sheet answered ${res.status}.`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

/** What a failed read or write means to the user. A deployment from before the generic store answers `unknown action`. */
export function sheetErrorText(e: unknown): string {
  if (!(e instanceof Error)) return 'The shared sheet could not be reached.'
  if (e.message === 'unknown action') return 'The shared sheet runs an older Apps Script: deploy scripts/address-book-sheet.gs as a new version.'
  return e.message
}

// Why the last read or write to the sheet failed, shown on the pages that use it. Undefined once one worked.
let sheetError: string | undefined
const sheetErrorListeners = new Set<() => void>()
export const getSheetError = () => sheetError
export function setSheetError(message: string | undefined) {
  if (sheetError === message) return
  sheetError = message
  sheetErrorListeners.forEach((l) => l())
}
const subscribeSheetError = (listener: () => void) => {
  sheetErrorListeners.add(listener)
  return () => { sheetErrorListeners.delete(listener) }
}
export const useSheetError = () => useSyncExternalStore(subscribeSheetError, getSheetError)

// The generic store. A cell comes back as text or, for data written before the store, sometimes as a number.

/** A row of a tab, keyed by its header. */
export type StoreRow = Record<string, unknown>
/** One change to a tab: replace or add the row with the same key columns, or remove every row matching all fields. */
export type StoreOp =
  | { tab: string; op: 'upsert'; key: string[]; row: Record<string, string | number> }
  | { tab: string; op: 'delete'; match: Record<string, string | number> }

const ADDRESS_TAB = 'address_book'
const ABI_TAB = 'abi_library'
const BIND_TAB = 'abi_bindings'
const POOL_TAB = 'pool_whitelist'

/** The tabs in a store answer; an answer without them is an error from the script. */
export function parseStore(payload: unknown, tabs: readonly string[]): Record<string, StoreRow[]> {
  const t = (payload as { tabs?: unknown } | null)?.tabs as Record<string, unknown> | undefined
  if (!t || typeof t !== 'object' || !tabs.every((name) => Array.isArray(t[name] ?? []))) {
    throw new Error(errorOf(payload) ?? 'The shared sheet sent an unexpected answer.')
  }
  return Object.fromEntries(tabs.map((name) => [name, ((t[name] ?? []) as unknown[]).filter((r): r is StoreRow => !!r && typeof r === 'object')]))
}

async function storeList(tabs: readonly string[]): Promise<Record<string, StoreRow[]>> {
  return parseStore(await call({ url: `${SHEET_URL}?action=store_list&tabs=${tabs.join(',')}` }), tabs)
}

/**
 * Applies changes in the sheet and returns the named tabs as they now are. The body is sent as text/plain so the
 * browser makes no preflight request, which Apps Script does not answer.
 */
async function storeWrite(ops: StoreOp[], tabs: readonly string[], token: string): Promise<Record<string, StoreRow[]>> {
  const body = JSON.stringify({ token, action: 'store_write', ops, tabs })
  return parseStore(await call({ url: SHEET_URL, method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body }), tabs)
}

/** A cell as trimmed text. */
const text = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim())
/** A cell as a whole number, or undefined when it is empty or not one. */
const whole = (v: unknown) => {
  const t = text(v)
  const n = Number(t)
  return t !== '' && Number.isInteger(n) ? n : undefined
}

// Address book: address, label, slot, chains (comma-separated network ids).
const MAX_LABEL = 40
const MAX_SLOT = 10_000

const addressRows = (rows: StoreRow[]): SheetRow[] => parseRows({
  rows: rows.map((r) => ({
    address: text(r.address).toLowerCase(),
    label: text(r.label),
    slot: whole(r.slot),
    chains: text(r.chains).split(',').map(whole).filter((c) => c !== undefined),
  })),
})

/** Every saved address in the sheet. */
export async function fetchRows(): Promise<SheetRow[]> {
  return addressRows((await storeList([ADDRESS_TAB]))[ADDRESS_TAB])
}

/**
 * The changes that save these rows over what the sheet holds: a row with neither label nor slot removes the address,
 * and a highlight another address already holds is replaced by the lowest free one, so no two addresses share a color.
 */
export function addressOps(current: readonly SheetRow[], rows: readonly SheetRow[]): StoreOp[] {
  const book = new Map(current.map((r) => [r.address, r]))
  const ops: StoreOp[] = []
  for (const input of rows) {
    const address = text(input.address).toLowerCase()
    if (!/^0x[0-9a-f]{40}$/.test(address)) continue
    const label = text(input.label).slice(0, MAX_LABEL)
    let slot = Number.isInteger(input.slot) && input.slot! >= 0 && input.slot! <= MAX_SLOT ? input.slot : undefined
    if (!label && slot === undefined) {
      book.delete(address)
      ops.push({ tab: ADDRESS_TAB, op: 'delete', match: { address } })
      continue
    }
    if (slot !== undefined && [...book.values()].some((r) => r.address !== address && r.slot === slot)) {
      const used = new Set([...book.values()].filter((r) => r.address !== address && r.slot !== undefined).map((r) => r.slot))
      slot = 0
      while (used.has(slot)) slot++
    }
    const chains = [...new Set((input.chains ?? []).filter((c) => Number.isInteger(c) && c > 0))]
    book.set(address, { address, ...(label ? { label } : {}), ...(slot !== undefined ? { slot } : {}), ...(chains.length ? { chains } : {}) })
    ops.push({ tab: ADDRESS_TAB, op: 'upsert', key: ['address'], row: { address, label, slot: slot ?? '', chains: chains.join(',') } })
  }
  return ops
}

/**
 * Saves rows in the sheet and returns every row after the write, as the sheet now holds them (a highlight already
 * given to another address is replaced by a free one, so the caller takes the returned rows as truth).
 */
export async function writeRows(rows: SheetRow[], token: string): Promise<SheetRow[]> {
  const current = await fetchRows()
  const ops = addressOps(current, rows)
  if (!ops.length) return current
  return addressRows((await storeWrite(ops, [ADDRESS_TAB], token))[ADDRESS_TAB])
}

// ABI library. An ABI is stored as its JSON text in one cell, so it must stay under a cell's size limit.
// abi_library: id, name, abi. abi_bindings: chain_id, address, abi_id (which library ABI a contract uses).
export type AbiSheetRow = { id: string; name: string; abi: string }
export type BindingSheetRow = { chainId: number; address: string; abiId: string }
export type AbiSnapshot = { abis: AbiSheetRow[]; bindings: BindingSheetRow[] }
/** One change to the ABI library, applied in order. A binding with no ABI id is not sent: unbinding is `unbind`. */
export type AbiOp =
  | { op: 'abi'; id: string; name: string; abi: unknown }
  | { op: 'abi_delete'; id: string }
  | { op: 'bind'; chainId: number; address: string; abiId: string }
  | { op: 'unbind'; chainId: number; address: string }

const MAX_CELL_CHARS = 49_000 // a Sheets cell holds at most 50,000 characters

/** Keeps the ABI and binding rows of the right shape; the ABI text is parsed by the caller, which reports bad ones. */
export function parseAbiSnapshot(payload: unknown): AbiSnapshot {
  const p = payload as { abis?: unknown; bindings?: unknown } | null
  if (!p || typeof p !== 'object' || !Array.isArray(p.abis) || !Array.isArray(p.bindings)) {
    throw new Error(errorOf(payload) ?? 'The shared sheet sent an unexpected answer.')
  }
  const abis: AbiSheetRow[] = []
  for (const r of p.abis as Record<string, unknown>[]) {
    if (r && typeof r.id === 'string' && r.id && typeof r.abi === 'string') {
      abis.push({ id: r.id, name: typeof r.name === 'string' && r.name ? r.name : r.id, abi: r.abi })
    }
  }
  const bindings: BindingSheetRow[] = []
  for (const r of p.bindings as Record<string, unknown>[]) {
    if (
      r && typeof r.chainId === 'number' && Number.isInteger(r.chainId) && r.chainId > 0
      && typeof r.address === 'string' && /^0x[0-9a-f]{40}$/i.test(r.address)
      && typeof r.abiId === 'string' && r.abiId
    ) {
      bindings.push({ chainId: r.chainId, address: r.address.toLowerCase(), abiId: r.abiId })
    }
  }
  return { abis, bindings }
}

const abiSnapshot = (tabs: Record<string, StoreRow[]>): AbiSnapshot => parseAbiSnapshot({
  abis: tabs[ABI_TAB].map((r) => ({ id: text(r.id), name: text(r.name), abi: text(r.abi) })),
  bindings: tabs[BIND_TAB].map((r) => ({ chainId: whole(r.chain_id), address: text(r.address), abiId: text(r.abi_id) })),
})

/** The ABI library and its aliases as the sheet holds them. */
export async function fetchAbiSnapshot(): Promise<AbiSnapshot> {
  return abiSnapshot(await storeList([ABI_TAB, BIND_TAB]))
}

/** The store changes for ABI library changes. Deleting an ABI also removes the aliases that use it. */
export function abiStoreOps(ops: readonly AbiOp[]): StoreOp[] {
  return ops.flatMap((op): StoreOp[] => {
    if (op.op === 'abi') {
      const id = text(op.id)
      const abi = JSON.stringify(op.abi)
      if (!id || typeof abi !== 'string') return []
      if (abi.length > MAX_CELL_CHARS) throw new Error('This ABI is too large for one cell of the shared sheet.')
      return [{ tab: ABI_TAB, op: 'upsert', key: ['id'], row: { id, name: text(op.name).slice(0, 200) || id, abi } }]
    }
    if (op.op === 'abi_delete') {
      return [{ tab: ABI_TAB, op: 'delete', match: { id: op.id } }, { tab: BIND_TAB, op: 'delete', match: { abi_id: op.id } }]
    }
    const address = text(op.address).toLowerCase()
    if (!/^0x[0-9a-f]{40}$/.test(address) || !Number.isInteger(op.chainId) || op.chainId <= 0) return []
    if (op.op === 'unbind') return [{ tab: BIND_TAB, op: 'delete', match: { chain_id: op.chainId, address } }]
    if (!op.abiId) return []
    return [{ tab: BIND_TAB, op: 'upsert', key: ['chain_id', 'address'], row: { chain_id: op.chainId, address, abi_id: op.abiId } }]
  })
}

/** Applies changes to the ABI library in the sheet and returns the library as it now is. */
export async function writeAbiOps(ops: AbiOp[], token: string): Promise<AbiSnapshot> {
  return abiSnapshot(await storeWrite(abiStoreOps(ops), [ABI_TAB, BIND_TAB], token))
}

// Pool whitelist of the Smart swap tool: chain_id, id, hook_data, meta. `meta` is the pool as the app detected it, as
// JSON text; the app checks the pool on-chain again before it swaps, so a hand-edited row cannot change what is swapped.
export type PoolSheetRow = { chainId: number; id: string; hookData: Hex; meta: string }
export type PoolOp =
  | { op: 'upsert'; chainId: number; id: string; hookData: Hex; meta: string }
  | { op: 'remove'; chainId: number; id: string }

const POOL_ID = /^0x([0-9a-f]{40}|[0-9a-f]{64})$/i
const HEX = /^0x([0-9a-f]{2})*$/i

/** Keeps the pool rows of the right shape; the caller parses `meta` and drops the rows it cannot read. */
export function parsePoolWhitelist(payload: unknown): PoolSheetRow[] {
  const p = payload as { pools?: unknown } | null
  if (!p || typeof p !== 'object' || !Array.isArray(p.pools)) {
    throw new Error(errorOf(payload) ?? 'The shared sheet sent an unexpected answer.')
  }
  const out: PoolSheetRow[] = []
  for (const r of p.pools as Record<string, unknown>[]) {
    if (
      r && typeof r.chainId === 'number' && Number.isInteger(r.chainId) && r.chainId > 0
      && typeof r.id === 'string' && POOL_ID.test(r.id) && typeof r.meta === 'string' && r.meta
    ) {
      const hookData = typeof r.hookData === 'string' && HEX.test(r.hookData) ? r.hookData.toLowerCase() as Hex : '0x'
      out.push({ chainId: r.chainId, id: r.id.toLowerCase(), hookData, meta: r.meta })
    }
  }
  return out
}

const poolRows = (rows: StoreRow[]): PoolSheetRow[] => parsePoolWhitelist({
  pools: rows.map((r) => ({ chainId: whole(r.chain_id), id: text(r.id), hookData: text(r.hook_data) || '0x', meta: text(r.meta) })),
})

/** Every whitelisted pool in the sheet, on every network. */
export async function fetchPoolWhitelist(): Promise<PoolSheetRow[]> {
  return poolRows((await storeList([POOL_TAB]))[POOL_TAB])
}

/** The store changes for pool whitelist changes. */
export function poolStoreOps(ops: readonly PoolOp[]): StoreOp[] {
  return ops.flatMap((op): StoreOp[] => {
    const id = text(op.id).toLowerCase()
    if (!POOL_ID.test(id) || !Number.isInteger(op.chainId) || op.chainId <= 0) return []
    if (op.op === 'remove') return [{ tab: POOL_TAB, op: 'delete', match: { chain_id: op.chainId, id } }]
    if (!HEX.test(op.hookData)) throw new Error('hookData must be hex.')
    if (op.hookData.length + op.meta.length > MAX_CELL_CHARS) throw new Error('This pool is too large for the shared sheet.')
    return [{ tab: POOL_TAB, op: 'upsert', key: ['chain_id', 'id'], row: { chain_id: op.chainId, id, hook_data: op.hookData.toLowerCase(), meta: op.meta } }]
  })
}

/** Applies changes to the pool whitelist in the sheet and returns the whitelist as it now is. */
export async function writePoolWhitelistOps(ops: PoolOp[], token: string): Promise<PoolSheetRow[]> {
  return poolRows((await storeWrite(poolStoreOps(ops), [POOL_TAB], token))[POOL_TAB])
}
