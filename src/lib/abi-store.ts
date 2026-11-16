import { useMemo, useSyncExternalStore } from 'react'
import { getAddress, isAddress, type Abi, type Address } from 'viem'
import {
  fetchAbiSnapshot, sheetEnabled, setSheetError, sheetErrorText, writeAbiOps, type AbiOp, type AbiSnapshot,
} from './address-book-sheet'
import { requestSheetToken, type SheetScope } from './sheet-token'

// ABIs saved by the user. Each is either local, in this browser, or global, in the shared sheet and mirrored here.
//
// An ABI is always saved on its own, with a name, in the library (`abi-lib:<id>` for local, `abi-glib:<id>` for
// global). A contract (network + address) uses an ABI by being aliased to one (`abi-bind:<chainId>:<address>` or
// `abi-gbind:<chainId>:<address>` → the ABI's id). An alias has the scope of the ABI it points to. An aliased ABI
// replaces any ABI an explorer has for that address. Every library ABI, aliased or not, is also searched by
// selector (see abi-library.ts). A local record shadows a global one with the same id.
const LIB_PREFIX = 'abi-lib:'
const BIND_PREFIX = 'abi-bind:'
const GLOBAL_LIB_PREFIX = 'abi-glib:'
const GLOBAL_BIND_PREFIX = 'abi-gbind:'
// Earlier builds saved one ABI per contract under these keys; `migrateLegacyAbis` moves them into the library.
const LEGACY_PREFIXES = ['abi:', 'v4-hook-abi:']
const ALL_PREFIXES = [LIB_PREFIX, BIND_PREFIX, GLOBAL_LIB_PREFIX, GLOBAL_BIND_PREFIX, ...LEGACY_PREFIXES]

const libKey = (id: string) => `${LIB_PREFIX}${id}`
const bindKey = (chainId: number, address: string) => `${BIND_PREFIX}${chainId}:${address.toLowerCase()}`
const globalBindKey = (chainId: number, address: string) => `${GLOBAL_BIND_PREFIX}${chainId}:${address.toLowerCase()}`

// A counter that changes whenever any saved ABI or alias changes (here or in another tab), so pages that
// decoded with the old set can decode again.
let version = 0
const listeners = new Set<() => void>()
function notify() {
  version++
  listeners.forEach((l) => l())
}
export const getAbiStoreVersion = () => version
export function subscribeAbiStore(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
/** Re-renders the caller whenever a saved ABI or alias changes; the value is meant for memo deps. */
export const useAbiStoreVersion = () => useSyncExternalStore(subscribeAbiStore, getAbiStoreVersion)

let fingerprint = ''
let fingerprintAt = -1

function computeFingerprint(): string {
  const parts: string[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && ALL_PREFIXES.some((p) => k.startsWith(p))) parts.push(`${k}\u0000${localStorage.getItem(k) ?? ''}`)
    }
  } catch {
    // Storage unavailable: no saved ABIs.
  }
  parts.sort()
  let h = 5381
  for (const ch of parts.join('\u0001')) h = (Math.imul(h, 33) ^ ch.charCodeAt(0)) >>> 0
  return `${parts.length}-${h.toString(36)}`
}

/**
 * A short digest of the content of every saved ABI and alias. Unlike the change counter it is the same after
 * a page reload, so a decoding cached before the reload is reused only when they are still the same, and
 * saving something that changes nothing does not invalidate anything.
 */
export function getAbiFingerprint(): string {
  if (fingerprintAt !== version) {
    fingerprint = computeFingerprint()
    fingerprintAt = version
  }
  return fingerprint
}
/** The fingerprint, re-read by the caller whenever it changes; meant for query keys. */
export const useAbiFingerprint = () => useSyncExternalStore(subscribeAbiStore, getAbiFingerprint)
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === null || ALL_PREFIXES.some((p) => e.key!.startsWith(p))) notify()
  })
}

const PARAM_KINDS = new Set(['function', 'event', 'error', 'constructor', 'fallback', 'receive'])

/** First reason an ABI item cannot be used for decoding, or undefined when it is fine. */
function badItem(item: unknown): string | undefined {
  if (!item || typeof item !== 'object') return 'is not an object'
  const { type, name, inputs, outputs } = item as Record<string, unknown>
  if (typeof type !== 'string' || !PARAM_KINDS.has(type)) return `has an unknown "type" (${JSON.stringify(type)})`
  if ((type === 'function' || type === 'event' || type === 'error') && typeof name !== 'string') return 'has no "name"'
  if (type !== 'fallback' && type !== 'receive' && !Array.isArray(inputs)) return 'has no "inputs" array'
  if (Array.isArray(inputs) && inputs.some((p) => !p || typeof (p as { type?: unknown }).type !== 'string')) return 'has an input without a "type"'
  if (type === 'function' && outputs !== undefined && !Array.isArray(outputs)) return 'has a non-array "outputs"'
  return undefined
}

/**
 * Parses pasted ABI JSON (an array, or an object with an `abi` field as Foundry/Hardhat emit). Every item
 * is checked so a malformed ABI is reported here instead of breaking decoding later; an empty ABI is
 * rejected because it would hide an explorer's ABI while decoding nothing.
 */
export function parseAbiText(text: string): { abi?: Abi; error?: string } {
  if (!text.trim()) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (e) {
    return { error: `Invalid JSON: ${(e as Error).message}` }
  }
  const abi = Array.isArray(parsed) ? parsed : (parsed as { abi?: unknown } | null)?.abi
  if (!Array.isArray(abi)) return { error: 'Expected a JSON ABI array or an object with an "abi" array' }
  if (abi.length === 0) return { error: 'The ABI is empty' }
  for (let i = 0; i < abi.length; i++) {
    const bad = badItem(abi[i])
    if (bad) return { error: `ABI item ${i} ${bad}` }
  }
  // Older ABIs may omit `outputs` on functions; viem expects the array.
  const normalized = abi.map((it) => (it.type === 'function' && !it.outputs ? { ...it, outputs: [] } : it))
  return { abi: normalized as Abi }
}

/** An ABI as shown when editing: readable JSON when it parses, the text as it is otherwise. */
export function prettyAbiText(text: string): string {
  const { abi } = parseAbiText(text)
  return abi ? JSON.stringify(abi, null, 2) : text
}

// ---------------------------------------------------------------------------------------------------------
// The library: ABIs saved on their own, with a name.

/** An ABI in the library. `id` never changes (the name can); `abiText` is what to show when editing it. */
export type AbiRecord = { id: string; name: string; abi?: Abi; error?: string; abiText: string; scope: SheetScope }

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

function recordFromStorage(id: string, raw: string, scope: SheetScope): AbiRecord {
  let name = ''
  let abiField: unknown
  try {
    const saved = JSON.parse(raw) as { name?: unknown; abi?: unknown } | null
    if (typeof saved?.name === 'string') name = saved.name.trim()
    abiField = saved?.abi
  } catch {
    // Unreadable record: it is listed under its key so it can still be removed.
  }
  if (!name) name = decodeURIComponent(id)
  const { abi, error } = parseAbiText(JSON.stringify({ abi: abiField }))
  const abiText = abi ? JSON.stringify(abi, null, 2) : abiField === undefined ? raw : JSON.stringify(abiField, null, 2)
  return { id, name, abi, error: abi ? undefined : (error ?? 'No ABI'), abiText, scope }
}

/** The records stored under a key prefix; the id is the key's suffix. */
function recordsUnder(prefix: string, scope: SheetScope): AbiRecord[] {
  const out: AbiRecord[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(prefix)) out.push(recordFromStorage(k.slice(prefix.length), localStorage.getItem(k) ?? '', scope))
    }
  } catch {
    // Storage unavailable: nothing is saved.
  }
  return out
}

/** Every ABI in the library, ordered by name. */
export function listAbis(): AbiRecord[] {
  const local = recordsUnder(LIB_PREFIX, 'local')
  const localIds = new Set(local.map((r) => r.id))
  return [...local, ...recordsUnder(GLOBAL_LIB_PREFIX, 'global').filter((r) => !localIds.has(r.id))]
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function getAbiRecord(id: string): AbiRecord | undefined {
  try {
    const local = localStorage.getItem(libKey(id))
    if (local !== null) return recordFromStorage(id, local, 'local')
    const shared = localStorage.getItem(`${GLOBAL_LIB_PREFIX}${id}`)
    return shared === null ? undefined : recordFromStorage(id, shared, 'global')
  } catch {
    return undefined
  }
}

/** Where an ABI is kept, or undefined when there is no such ABI. */
export const scopeOfAbi = (id: string): SheetScope | undefined => getAbiRecord(id)?.scope

/** Whether another ABI already has this name (names are compared ignoring case and surrounding spaces). */
export function abiNameTaken(name: string, exceptId?: string): boolean {
  return listAbis().some((r) => r.id !== exceptId && sameName(r.name, name))
}

/** Adds an ABI to the library, or with `id` replaces that ABI's name and content. Returns its id. */
export function saveAbiRecord(input: { id?: string; name: string; abi: Abi }): string {
  const id = input.id ?? newId()
  try {
    localStorage.setItem(libKey(id), JSON.stringify({ id, name: input.name.trim(), abi: input.abi }))
  } catch {
    // Storage full or unavailable: the ABI does not persist.
  }
  notify()
  return id
}

// ---------------------------------------------------------------------------------------------------------
// Aliases: which library ABI a contract uses.

export type Binding = { chainId: number; address: Address; abiId: string }

export function boundAbiId(chainId: number, address: string): string | undefined {
  try {
    return localStorage.getItem(bindKey(chainId, address)) ?? localStorage.getItem(globalBindKey(chainId, address)) ?? undefined
  } catch {
    return undefined
  }
}

/** Makes the contract use this library ABI (replacing the one it used before). */
export function bindAbi(chainId: number, address: string, abiId: string) {
  try {
    localStorage.setItem(bindKey(chainId, address), abiId)
  } catch {
    // Storage full or unavailable: the alias does not persist.
  }
  notify()
}

/** The contract goes back to the ABI an explorer has for it, if any. */
export function unbindAbi(chainId: number, address: string) {
  try {
    localStorage.removeItem(bindKey(chainId, address))
  } catch {
    // Storage unavailable: nothing to remove.
  }
  notify()
}

/** Every alias, ordered by network then address. */
export function listBindings(): Binding[] {
  const byKey = new Map<string, Binding>()
  try {
    // Local aliases are read after the shared ones, so they win for the same contract.
    for (const prefix of [GLOBAL_BIND_PREFIX, BIND_PREFIX]) {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        const m = k?.startsWith(prefix) ? /^abi-g?bind:(\d+):(0x[0-9a-fA-F]{40})$/.exec(k) : null
        const abiId = m && k ? localStorage.getItem(k) : null
        if (m && abiId) byKey.set(`${m[1]}:${m[2].toLowerCase()}`, { chainId: Number(m[1]), address: getAddress(m[2].toLowerCase()), abiId })
      }
    }
  } catch {
    // Storage unavailable: nothing is saved.
  }
  return [...byKey.values()].sort((a, b) => a.chainId - b.chainId || a.address.localeCompare(b.address))
}

/** Deletes an ABI from the library together with the aliases that used it. Returns how many aliases went. */
export function removeAbiRecord(id: string): number {
  const aliases = listBindings().filter((b) => b.abiId === id)
  try {
    for (const b of aliases) localStorage.removeItem(bindKey(b.chainId, b.address))
    localStorage.removeItem(libKey(id))
  } catch {
    // Storage unavailable: nothing to remove.
  }
  notify()
  return aliases.length
}

/** The library ABI a contract is aliased to, if any (and still there). */
export function loadAbiRecord(chainId: number, address: string): AbiRecord | undefined {
  const id = boundAbiId(chainId, address)
  return id ? getAbiRecord(id) : undefined
}

/** The ABI a contract uses by alias; undefined when it has none or that ABI cannot be used. */
export function loadAbi(chainId: number, address: string): Abi | undefined {
  return loadAbiRecord(chainId, address)?.abi
}

/** The aliased ABI record of a contract, re-read when anything saved changes. */
export function useBoundAbi(chainId: number | undefined, address: string | undefined): AbiRecord | undefined {
  const v = useAbiStoreVersion()
  return useMemo(
    () => (chainId !== undefined && address && isAddress(address, { strict: false }) ? loadAbiRecord(chainId, address) : undefined),
    // `v` changes whenever an ABI or alias does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chainId, address, v],
  )
}

// ---------------------------------------------------------------------------------------------------------
// Moving ABIs saved per contract by earlier builds into the library.

/**
 * Turns every ABI saved per contract (`abi:<chain>:<address>`, `v4-hook-abi:<chain>:<address>`) into a library
 * ABI plus an alias. Contracts that saved the same ABI share one library ABI. `nameFor` proposes the ABI's
 * name (made unique here). An entry that does not parse decoded nothing, so it is dropped. Safe to run
 * repeatedly; returns how many contracts were moved.
 */
export function migrateLegacyAbis(nameFor: (chainId: number, address: Address) => string): number {
  const found = new Map<string, { chainId: number; address: Address; text: string; legacy: boolean; storageKeys: string[] }>()
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      const m = k ? /^(abi|v4-hook-abi):(\d+):(0x[0-9a-fA-F]{40})$/.exec(k) : null
      if (!m || !k) continue
      const id = `${m[2]}:${m[3].toLowerCase()}`
      const isLegacy = m[1] === 'v4-hook-abi'
      const prev = found.get(id)
      const entry = { chainId: Number(m[2]), address: getAddress(m[3].toLowerCase()), text: localStorage.getItem(k) ?? '', legacy: isLegacy, storageKeys: [...(prev?.storageKeys ?? []), k] }
      // The newer key wins over the older one saved for the same contract.
      if (!prev || (prev.legacy && !isLegacy)) found.set(id, entry)
      else prev.storageKeys.push(k)
    }
    if (found.size === 0) return 0

    const taken = new Set(listAbis().map((r) => r.name.trim().toLowerCase()))
    const byContent = new Map<string, string>()
    let moved = 0
    for (const e of [...found.values()].sort((a, b) => a.chainId - b.chainId || a.address.localeCompare(b.address))) {
      const { abi } = parseAbiText(e.text)
      if (abi) {
        const content = JSON.stringify(abi)
        let id = byContent.get(content)
        if (!id) {
          const base = nameFor(e.chainId, e.address).trim() || 'ABI'
          let name = base
          for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base} (${n})`
          taken.add(name.toLowerCase())
          id = newId()
          localStorage.setItem(libKey(id), JSON.stringify({ id, name, abi }))
          byContent.set(content, id)
        }
        localStorage.setItem(bindKey(e.chainId, e.address), id)
        moved++
      }
      for (const k of e.storageKeys) localStorage.removeItem(k)
    }
    notify()
    return moved
  } catch {
    return 0
  }
}

// ---------------------------------------------------------------------------------------------------------
// The shared sheet. Global ABIs and aliases are read from it with the address book (see startAddressBookSync).
// Each change to a global item is sent with the token the user types for it (see sheet-token.ts), and the sheet's
// answer replaces the local mirror. Local items are changed only in this browser.

// Sequence numbers keep a read that started before a write from overwriting that write's result.
let abiRequestSeq = 0
let abiLastWriteSeq = 0

/** Replaces the mirror of the shared library and aliases with the sheet's, and tells every page that uses them. */
function applySnapshot(snap: AbiSnapshot) {
  try {
    const shared = new Set(snap.abis.map((r) => r.id))
    const stale: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k) continue
      if (k.startsWith(GLOBAL_LIB_PREFIX) || k.startsWith(GLOBAL_BIND_PREFIX)) stale.push(k)
      // Local copies of what the sheet now has are the same items in two places: the shared one stays.
      else if (k.startsWith(LIB_PREFIX) && shared.has(k.slice(LIB_PREFIX.length))) stale.push(k)
      else if (k.startsWith(BIND_PREFIX) && shared.has(localStorage.getItem(k) ?? '')) stale.push(k)
    }
    stale.forEach((k) => localStorage.removeItem(k))
    for (const r of snap.abis) {
      let abi: unknown
      try {
        abi = JSON.parse(r.abi)
      } catch {
        // Kept as it is: the library shows the record with its error.
      }
      localStorage.setItem(`${GLOBAL_LIB_PREFIX}${r.id}`, JSON.stringify({ id: r.id, name: r.name, abi }))
    }
    for (const b of snap.bindings) {
      if (shared.has(b.abiId)) localStorage.setItem(`${GLOBAL_BIND_PREFIX}${b.chainId}:${b.address}`, b.abiId)
    }
  } catch {
    // Storage unavailable or full: the mirror still applies until the page is closed.
  }
  notify()
}

/** Sends changes to the shared library, asking for the token first. Resolves to false when nothing changed. */
async function changeShared(build: () => AbiOp[]): Promise<boolean> {
  const token = sheetEnabled ? await requestSheetToken() : undefined
  if (!token) return false
  const seq = ++abiRequestSeq
  try {
    const snap = await writeAbiOps(build(), token)
    if (seq > abiLastWriteSeq) {
      abiLastWriteSeq = seq
      applySnapshot(snap)
    }
    setSheetError(undefined)
    return true
  } catch (e) {
    const message = sheetErrorText(e)
    setSheetError(message === 'unauthorized' ? 'The token is not correct.' : message)
    return false
  }
}

/**
 * Saves an ABI in this browser or in the shared sheet, and moves it between the two when the scope changes. Moving
 * an ABI to the shared sheet moves its aliases with it; moving it out keeps them, as local aliases. `alias` makes
 * a contract use the ABI in the same change. Resolves to the ABI's id, or undefined when the change did not happen.
 */
export async function commitAbiRecord(input: {
  id?: string; name: string; abi: Abi; scope: SheetScope; alias?: { chainId: number; address: string }
}): Promise<string | undefined> {
  const id = input.id ?? newId()
  const before = scopeOfAbi(id)
  const name = input.name.trim()
  if (input.scope === 'local') {
    if (before !== 'global') {
      saveAbiRecord({ id, name, abi: input.abi })
      if (input.alias && !(await commitBind(input.alias.chainId, input.alias.address, id))) return undefined
      return id
    }
    // Moving out of the shared library: the sheet drops the ABI and its aliases; the aliases are kept here.
    const aliases = listBindings().filter((b) => b.abiId === id)
    if (!(await changeShared(() => [{ op: 'abi_delete', id }]))) return undefined
    saveAbiRecord({ id, name, abi: input.abi })
    for (const b of aliases) bindAbi(b.chainId, b.address, id)
    return id
  }
  const ok = await changeShared(() => {
    const ops: AbiOp[] = [{ op: 'abi', id, name, abi: input.abi }]
    // Moving into the shared library: the aliases of this ABI become shared with it.
    if (before === 'local') {
      for (const b of listBindings()) if (b.abiId === id) ops.push({ op: 'bind', chainId: b.chainId, address: b.address.toLowerCase(), abiId: id })
    }
    if (input.alias) ops.push({ op: 'bind', chainId: input.alias.chainId, address: input.alias.address.toLowerCase(), abiId: id })
    return ops
  })
  return ok ? id : undefined
}

/** Deletes an ABI from wherever it is kept, with its aliases. Resolves to false when a shared delete did not happen. */
export async function commitRemoveAbi(id: string): Promise<boolean> {
  if (scopeOfAbi(id) !== 'global') {
    removeAbiRecord(id)
    return true
  }
  return changeShared(() => [{ op: 'abi_delete', id }])
}

/**
 * Makes a contract use an ABI (or, without one, stops it using any), in the scope of that ABI. A contract that was
 * aliased in the shared library needs the token to change, even when the new alias is local. Resolves to false
 * when the change did not happen.
 */
export async function commitBind(chainId: number, address: string, abiId?: string): Promise<boolean> {
  const a = address.toLowerCase()
  const wasShared = localStorage.getItem(globalBindKey(chainId, a)) !== null
  const toShared = abiId !== undefined && scopeOfAbi(abiId) === 'global'
  if (!wasShared && !toShared) {
    if (abiId) bindAbi(chainId, address, abiId)
    else unbindAbi(chainId, address)
    return true
  }
  const ok = await changeShared(() => {
    const ops: AbiOp[] = []
    if (wasShared) ops.push({ op: 'unbind', chainId, address: a })
    if (toShared && abiId) ops.push({ op: 'bind', chainId, address: a, abiId })
    return ops
  })
  if (!ok) return false
  // The shared change has replaced the mirror; a local alias of this contract is replaced too.
  if (!abiId || toShared) unbindAbi(chainId, address)
  else bindAbi(chainId, address, abiId)
  return true
}

/**
 * Reads the shared library. A read that started before a write finished is dropped, so it cannot undo that write.
 */
export async function refreshAbiLibrary() {
  if (!sheetEnabled) return
  const seq = ++abiRequestSeq
  try {
    const snap = await fetchAbiSnapshot()
    if (seq <= abiLastWriteSeq) return
    applySnapshot(snap)
    setSheetError(undefined)
  } catch (e) {
    setSheetError(sheetErrorText(e))
  }
}
