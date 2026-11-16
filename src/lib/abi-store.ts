import { useMemo, useSyncExternalStore } from 'react'
import { getAddress, isAddress, type Abi, type Address } from 'viem'

// ABIs saved by the user in this browser.
//
// An ABI is always saved on its own, with a name, in the library (`abi-lib:<id>`). A contract (network +
// address) uses an ABI by being aliased to one (`abi-bind:<chainId>:<address>` → the ABI's id): the ABI is
// chosen from the library, or added and aliased in one step. An aliased ABI replaces any ABI an explorer has
// for that address. Every library ABI, aliased or not, is also searched by selector (see abi-library.ts).
const LIB_PREFIX = 'abi-lib:'
const BIND_PREFIX = 'abi-bind:'
// Earlier builds saved one ABI per contract under these keys; `migrateLegacyAbis` moves them into the library.
const LEGACY_PREFIXES = ['abi:', 'v4-hook-abi:']
const ALL_PREFIXES = [LIB_PREFIX, BIND_PREFIX, ...LEGACY_PREFIXES]

const libKey = (id: string) => `${LIB_PREFIX}${id}`
const bindKey = (chainId: number, address: string) => `${BIND_PREFIX}${chainId}:${address.toLowerCase()}`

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
export type AbiRecord = { id: string; name: string; abi?: Abi; error?: string; abiText: string }

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

function recordFromStorage(k: string, raw: string): AbiRecord {
  // The id is the key's suffix. Records saved before ids existed (`abi-lib:<name>`) have no `id` field.
  const id = k.slice(LIB_PREFIX.length)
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
  return { id, name, abi, error: abi ? undefined : (error ?? 'No ABI'), abiText }
}

/** Every ABI in the library, ordered by name. */
export function listAbis(): AbiRecord[] {
  const out: AbiRecord[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(LIB_PREFIX)) out.push(recordFromStorage(k, localStorage.getItem(k) ?? ''))
    }
  } catch {
    // Storage unavailable: nothing is saved.
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

export function getAbiRecord(id: string): AbiRecord | undefined {
  try {
    const raw = localStorage.getItem(libKey(id))
    return raw === null ? undefined : recordFromStorage(libKey(id), raw)
  } catch {
    return undefined
  }
}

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
    return localStorage.getItem(bindKey(chainId, address)) ?? undefined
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
  const out: Binding[] = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      const m = k?.startsWith(BIND_PREFIX) ? /^abi-bind:(\d+):(0x[0-9a-fA-F]{40})$/.exec(k) : null
      const abiId = m && k ? localStorage.getItem(k) : null
      if (m && abiId) out.push({ chainId: Number(m[1]), address: getAddress(m[2].toLowerCase()), abiId })
    }
  } catch {
    // Storage unavailable: nothing is saved.
  }
  return out.sort((a, b) => a.chainId - b.chainId || a.address.localeCompare(b.address))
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
