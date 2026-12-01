import { useEffect, useSyncExternalStore } from 'react'
import { getAddress, isAddress, isHex, type Hex } from 'viem'
import { classifyPoolInput, type PoolRef } from '../pools/pool-ref'
import { fetchPoolWhitelist, sheetEnabled, setSheetError, sheetErrorText, writePoolWhitelistOps, type PoolOp, type PoolSheetRow } from './address-book-sheet'
import { fromJson, toJson } from './json-bigint'
import { requestSheetToken, type SheetScope } from './sheet-token'

// The pools the Smart swap tool routes through, one list per network. Each pool is either local, kept in this browser
// (`pool-whitelist:<chainId>` in localStorage), or global, kept in the shared sheet and mirrored in this browser
// (`pool-whitelist-global`). The same pool in both places is the global one. Each entry keeps the pool as the app
// detected it, so opening the page needs no lookup per pool; the pools of a route are checked on-chain again before a swap.

export type WhitelistPool = { chainId: number; id: string; hookData: Hex; ref: PoolRef; scope: SheetScope }
type Stored = { id: string; hookData: Hex; ref: PoolRef }

const localKey = (chainId: number) => `pool-whitelist:${chainId}`
const GLOBAL_KEY = 'pool-whitelist-global'

const validHex = (h: unknown): h is Hex => typeof h === 'string' && isHex(h) && h.length % 2 === 0
const token = (t: unknown) => {
  const x = t as { address?: unknown; symbol?: unknown; decimals?: unknown } | null
  return !!x && typeof x.address === 'string' && isAddress(x.address, { strict: false }) && typeof x.symbol === 'string'
    && typeof x.decimals === 'number' && Number.isInteger(x.decimals) && x.decimals >= 0 && x.decimals <= 255
}

/** The pool kept in a row, when it is a pool of this network with this id; anything else is dropped rather than shown. */
export function parsePoolMeta(meta: unknown, chainId: number, id: string): PoolRef | undefined {
  const r = meta as Partial<PoolRef> & Record<string, unknown> | null
  if (!r || typeof r !== 'object' || r.chainId !== chainId || typeof r.id !== 'string' || r.id.toLowerCase() !== id.toLowerCase()) return undefined
  if (!token(r.token0) || !token(r.token1) || typeof r.source !== 'string') return undefined
  const base = { chainId, token0: { ...r.token0!, address: getAddress(r.token0!.address) }, token1: { ...r.token1!, address: getAddress(r.token1!.address) }, source: r.source }
  if (r.version === 'v2' && classifyPoolInput(id) === 'pool-address') return { ...base, version: 'v2', id: getAddress(id) }
  if (r.version === 'v3' && classifyPoolInput(id) === 'pool-address' && typeof r.fee === 'number' && typeof r.tickSpacing === 'number') {
    return { ...base, version: 'v3', id: getAddress(id), fee: r.fee, tickSpacing: r.tickSpacing }
  }
  if (r.version === 'v4' && classifyPoolInput(id) === 'v4-pool-id') {
    const k = r.key as Record<string, unknown> | undefined
    if (
      k && typeof k.currency0 === 'string' && isAddress(k.currency0, { strict: false }) && typeof k.currency1 === 'string' && isAddress(k.currency1, { strict: false })
      && typeof k.fee === 'number' && typeof k.tickSpacing === 'number' && typeof k.hooks === 'string' && isAddress(k.hooks, { strict: false })
    ) {
      const key = { currency0: getAddress(k.currency0), currency1: getAddress(k.currency1), fee: k.fee, tickSpacing: k.tickSpacing, hooks: getAddress(k.hooks) }
      return { ...base, version: 'v4', id: id.toLowerCase() as Hex, key }
    }
  }
  return undefined
}

const fromRow = (row: PoolSheetRow): WhitelistPool | undefined => {
  try {
    const ref = parsePoolMeta(fromJson(row.meta), row.chainId, row.id)
    return ref && { chainId: row.chainId, id: row.id, hookData: row.hookData, ref, scope: 'global' }
  } catch {
    return undefined
  }
}

// State. Local lists are read from storage on first use per network; the global list is the last sheet read.
const local = new Map<number, Stored[]>()
let globalRows: WhitelistPool[] | undefined
let version = 0
const listeners = new Set<() => void>()
const notify = () => {
  version++
  listeners.forEach((l) => l())
}

function readStorage(key: string): unknown {
  try {
    const raw = localStorage.getItem(key)
    return raw ? fromJson(raw) : undefined
  } catch {
    return undefined
  }
}
function writeStorage(key: string, value: unknown) {
  try {
    localStorage.setItem(key, toJson(value))
  } catch {
    // Storage full or unavailable: the list still applies until the page is closed.
  }
}

function localOf(chainId: number): Stored[] {
  let list = local.get(chainId)
  if (!list) {
    const raw = readStorage(localKey(chainId))
    list = Array.isArray(raw)
      ? raw.flatMap((s: Partial<Stored>) => {
        const ref = typeof s?.id === 'string' ? parsePoolMeta(s.ref, chainId, s.id) : undefined
        return ref ? [{ id: s.id!.toLowerCase(), hookData: validHex(s.hookData) ? s.hookData : '0x', ref }] : []
      })
      : []
    local.set(chainId, list)
  }
  return list
}
function saveLocal(chainId: number, list: Stored[]) {
  local.set(chainId, list)
  writeStorage(localKey(chainId), list)
  notify()
}

function globalList(): WhitelistPool[] {
  if (!globalRows) {
    const raw = readStorage(GLOBAL_KEY)
    globalRows = Array.isArray(raw) ? (raw as PoolSheetRow[]).flatMap((r) => fromRow(r) ?? []) : []
  }
  return globalRows
}

/** Replaces the global list with what the sheet holds; a local entry the sheet now has is dropped (the global one stays). */
function applyRows(rows: PoolSheetRow[]) {
  globalRows = rows.flatMap((r) => fromRow(r) ?? [])
  writeStorage(GLOBAL_KEY, rows)
  const byChain = new Map<number, Set<string>>()
  for (const g of globalRows) byChain.set(g.chainId, (byChain.get(g.chainId) ?? new Set()).add(g.id))
  for (const [chainId, ids] of byChain) {
    const list = localOf(chainId)
    const kept = list.filter((s) => !ids.has(s.id))
    if (kept.length !== list.length) {
      local.set(chainId, kept)
      writeStorage(localKey(chainId), kept)
    }
  }
  notify()
}

/** Every whitelisted pool of a network: the global ones, then the local ones, each in the order they were added. */
export function listPoolWhitelist(chainId: number): WhitelistPool[] {
  const g = globalList().filter((p) => p.chainId === chainId)
  const ids = new Set(g.map((p) => p.id))
  const l = localOf(chainId).filter((s) => !ids.has(s.id)).map((s): WhitelistPool => ({ chainId, ...s, scope: 'local' }))
  return [...g, ...l]
}

const cached = new Map<number, { version: number; list: WhitelistPool[] }>()
const snapshot = (chainId: number) => {
  const hit = cached.get(chainId)
  if (hit?.version === version) return hit.list
  const list = listPoolWhitelist(chainId)
  cached.set(chainId, { version, list })
  return list
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** The whitelist of a network, re-read when it changes; the sheet is read when the caller mounts. */
export function usePoolWhitelist(chainId: number): WhitelistPool[] {
  useEffect(() => { void refreshPoolWhitelist() }, [])
  return useSyncExternalStore(subscribe, () => snapshot(chainId))
}

/** True while a page shows the whitelist, so the shared sync reads it only then. */
export const poolWhitelistWatched = () => listeners.size > 0

// Sequence numbers keep a read that started before a write from overwriting that write's result.
let requestSeq = 0
let lastWriteSeq = 0

/** Reads the shared sheet. A read that started before a write finished is dropped, so it cannot undo that write. */
export async function refreshPoolWhitelist() {
  if (!sheetEnabled) return
  const seq = ++requestSeq
  try {
    const rows = await fetchPoolWhitelist()
    if (seq <= lastWriteSeq) return
    applyRows(rows)
    setSheetError(undefined)
  } catch (e) {
    setSheetError(sheetErrorText(e))
  }
}

/** Why the last change to the shared sheet failed (English, for `tr`); undefined after one that worked. */
let lastWriteError: string | undefined
export const lastPoolWriteError = () => lastWriteError

/** What a failed write means to the user (`sheetErrorText` already explains an outdated script). */
export const poolWriteErrorText = (message: string) => (message === 'unauthorized' ? 'The token is not correct.' : message)

/** Sends changes to the sheet with the token the user types. False when there is no token or the sheet refused them. */
async function writeGlobal(ops: PoolOp[]): Promise<boolean> {
  const tokenText = sheetEnabled ? await requestSheetToken() : undefined
  if (!tokenText) {
    lastWriteError = 'No sheet token was entered.'
    return false
  }
  try {
    const seq = ++requestSeq
    const rows = await writePoolWhitelistOps(ops, tokenText)
    if (seq > lastWriteSeq) {
      lastWriteSeq = seq
      applyRows(rows)
    }
    setSheetError(undefined)
    lastWriteError = undefined
    return true
  } catch (e) {
    lastWriteError = poolWriteErrorText(sheetErrorText(e))
    setSheetError(lastWriteError)
    return false
  }
}

const upsertOp = (chainId: number, p: { ref: PoolRef; hookData: Hex }): PoolOp =>
  ({ op: 'upsert', chainId, id: p.ref.id.toLowerCase(), hookData: p.hookData, meta: toJson(p.ref) })

const scopeOf = (chainId: number, id: string) => listPoolWhitelist(chainId).find((p) => p.id === id.toLowerCase())

/** Adds pools (or updates their hookData) in this browser or in the shared sheet. */
export async function addPools(chainId: number, pools: readonly { ref: PoolRef; hookData?: Hex }[], scope: SheetScope): Promise<boolean> {
  const items = pools.map((p) => ({ ref: p.ref, hookData: p.hookData ?? '0x' as Hex }))
  if (scope === 'global') return writeGlobal(items.map((p) => upsertOp(chainId, p)))
  const ids = new Set(items.map((p) => p.ref.id.toLowerCase()))
  const globalIds = new Set(globalList().filter((g) => g.chainId === chainId).map((g) => g.id))
  const added = items.filter((p) => !globalIds.has(p.ref.id.toLowerCase())).map((p) => ({ id: p.ref.id.toLowerCase(), ...p }))
  saveLocal(chainId, [...localOf(chainId).filter((s) => !ids.has(s.id)), ...added])
  return true
}

/** Removes a pool from wherever it is kept. */
export async function removePool(chainId: number, id: string): Promise<boolean> {
  const entry = scopeOf(chainId, id)
  if (!entry) return true
  if (entry.scope === 'global') return writeGlobal([{ op: 'remove', chainId, id: entry.id }])
  saveLocal(chainId, localOf(chainId).filter((s) => s.id !== entry.id))
  return true
}

/** Changes the default hookData of a pool. */
export async function setPoolHookData(chainId: number, id: string, hookData: Hex): Promise<boolean> {
  const entry = scopeOf(chainId, id)
  if (!entry || !validHex(hookData)) return false
  if (entry.scope === 'global') return writeGlobal([upsertOp(chainId, { ref: entry.ref, hookData })])
  saveLocal(chainId, localOf(chainId).map((s) => (s.id === entry.id ? { ...s, hookData } : s)))
  return true
}

/** Moves a pool between this browser and the shared sheet. */
export async function movePool(chainId: number, id: string, scope: SheetScope): Promise<boolean> {
  const entry = scopeOf(chainId, id)
  if (!entry || entry.scope === scope) return true
  if (scope === 'global') {
    const ok = await writeGlobal([upsertOp(chainId, entry)])
    if (ok) saveLocal(chainId, localOf(chainId).filter((s) => s.id !== entry.id))
    return ok
  }
  const ok = await writeGlobal([{ op: 'remove', chainId, id: entry.id }])
  if (ok) saveLocal(chainId, [...localOf(chainId), { id: entry.id, hookData: entry.hookData, ref: entry.ref }])
  return ok
}

/**
 * The distinct pool inputs in pasted text, and the ones that are not pools. Inputs are one per line or separated by
 * commas, semicolons or spaces; a pasted JSON or JavaScript array works too (brackets and quotes are ignored).
 */
export function parsePoolInputs(text: string): { inputs: string[]; invalid: string[] } {
  const seen = new Set<string>()
  const inputs: string[] = []
  const invalid: string[] = []
  for (const part of text.split(/[\s,;[\]'"`]+/)) {
    const s = part.trim()
    if (!s || seen.has(s.toLowerCase())) continue
    seen.add(s.toLowerCase())
    if (classifyPoolInput(s) === 'invalid') invalid.push(s)
    else inputs.push(s)
  }
  return { inputs, invalid }
}

/** Forgets every in-memory list (tests). */
export function resetPoolWhitelistForTests() {
  local.clear()
  cached.clear()
  globalRows = undefined
  requestSeq = 0
  lastWriteSeq = 0
  notify()
}
