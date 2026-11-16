import { useSyncExternalStore } from 'react'

// Transport between the shared (global) data and a Google Sheet. The sheet is read and written through a Google Apps
// Script web app (see scripts/address-book-sheet.gs), so the browser needs no Google sign-in. Reads are open; every
// write needs the sheet token, which the user types for each change (see sheet-token.ts) and which is not kept.
//   VITE_ADDRESS_BOOK_SHEET_URL  the web app URL (ends in /exec). Without it, everything stays in this browser.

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

export const sheetErrorText = (e: unknown) => (e instanceof Error ? e.message : 'The shared sheet could not be reached.')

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

/** Every saved address in the sheet. */
export async function fetchRows(): Promise<SheetRow[]> {
  return parseRows(await call({ url: `${SHEET_URL}?action=list` }))
}

/**
 * Saves rows in the sheet and returns every row after the write, as the sheet now holds them (a highlight the
 * sheet already gave to another address is replaced by a free one, so the caller takes the returned rows as truth).
 * The body is sent as text/plain so the browser makes no preflight request, which Apps Script does not answer.
 */
export async function writeRows(rows: SheetRow[], token: string): Promise<SheetRow[]> {
  const body = JSON.stringify({ token, action: 'upsert', rows })
  return parseRows(await call({
    url: SHEET_URL,
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body,
  }))
}

// ABI library. An ABI is stored as its JSON text in one cell, so it must stay under a cell's size limit.
export type AbiSheetRow = { id: string; name: string; abi: string }
export type BindingSheetRow = { chainId: number; address: string; abiId: string }
export type AbiSnapshot = { abis: AbiSheetRow[]; bindings: BindingSheetRow[] }
/** One change to the ABI library, applied by the sheet in order. A binding with no ABI id is not sent: unbinding is `unbind`. */
export type AbiOp =
  | { op: 'abi'; id: string; name: string; abi: unknown }
  | { op: 'abi_delete'; id: string }
  | { op: 'bind'; chainId: number; address: string; abiId: string }
  | { op: 'unbind'; chainId: number; address: string }

/** Keeps the ABI and binding rows of the right shape; the ABI text is parsed by the caller, which reports bad ones. */
export function parseAbiSnapshot(payload: unknown): AbiSnapshot {
  const p = payload as { abis?: unknown; bindings?: unknown } | null
  if (!p || typeof p !== 'object' || !Array.isArray(p.abis) || !Array.isArray(p.bindings)) {
    throw new Error(errorOf(payload) ?? 'The shared sheet sent an unexpected answer.')
  }
  const abis: AbiSheetRow[] = []
  for (const r of p.abis as Record<string, unknown>[]) {
    if (r && typeof r.id === 'string' && r.id && typeof r.abi === 'string') {
      abis.push({ id: r.id, name: typeof r.name === 'string' ? r.name : r.id, abi: r.abi })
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

/** The ABI library and its aliases as the sheet holds them. */
export async function fetchAbiSnapshot(): Promise<AbiSnapshot> {
  return parseAbiSnapshot(await call({ url: `${SHEET_URL}?action=abi_list` }))
}

/** Applies changes to the ABI library in the sheet and returns the library as it now is. */
export async function writeAbiOps(ops: AbiOp[], token: string): Promise<AbiSnapshot> {
  const body = JSON.stringify({ token, action: 'abi_write', ops })
  return parseAbiSnapshot(await call({
    url: SHEET_URL,
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body,
  }))
}
