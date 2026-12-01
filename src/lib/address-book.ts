import { useSyncExternalStore } from 'react'
import { fetchRows, sheetEnabled, setSheetError, sheetErrorText, useSheetError, writeRows, type SheetRow } from './address-book-sheet'
import { refreshAbiLibrary } from './abi-store'
import { poolWhitelistWatched, refreshPoolWhitelist } from './pool-whitelist'
import { requestSheetToken, type SheetScope } from './sheet-token'

// Labels and highlights the user gives to addresses. Each one is either local, kept in this browser
// (`addr-tag:<address>` in localStorage), or global, kept in the shared sheet and mirrored in this browser
// (`addr-global:<address>`). A local entry shadows a global one for the same address.
// An account (an address with no code) is the same account on every network, so its tag applies
// everywhere. The user chooses where a tag applies: every network, or a list of networks (`chains`), since the same
// contract address can hold different code on another network. Tags saved before this with a single `chainId`
// apply on that network; tags without one apply everywhere.
//
// A highlighted address gets a color of its own. The user does not pick it: every highlighted address is
// given its own "slot", the lowest number nobody else uses, and a slot is a color. So no two highlighted
// addresses ever share a color, on any page, and an address keeps its color from one visit to the next.
const PREFIX = 'addr-tag:'
const GLOBAL_PREFIX = 'addr-global:'
export const MAX_LABEL = 40
const MAX_SLOT = 10_000

// Hues follow the golden angle, so each new slot lands far from all earlier ones; after a few rounds the
// lightness changes too, which keeps neighbouring hues apart.
const GOLDEN_ANGLE = 137.50776
const LIGHTNESS = [62, 52, 72]
export const slotHue = (slot: number) => (25 + slot * GOLDEN_ANGLE) % 360
export const colorCss = (slot: number | undefined): string | undefined =>
  slot === undefined ? undefined : `oklch(${LIGHTNESS[Math.floor(slot / 8) % LIGHTNESS.length]}% 0.17 ${slotHue(slot).toFixed(1)})`

/**
 * `slot` is set when the address is highlighted (it picks the color); the label is optional. `chains` lists the
 * networks the tag applies on. Absent, the tag applies on every network.
 */
export type AddressTag = { label?: string; slot?: number; chains?: number[] }
/** Where an entry is kept: in this browser (`local`) or in the shared sheet (`global`). */
export type TagScope = SheetScope

/** Local entries (this browser only). */
const tags = new Map<string, AddressTag>()
/** Global entries, as the shared sheet holds them at the last read. */
const globalTags = new Map<string, AddressTag>()
/**
 * Entries chosen for the transaction page being viewed only: never saved, and dropped with `clearPageTags`. They
 * apply over every saved entry for their address.
 */
const pageTags = new Map<string, AddressTag>()
let loadedFrom: Storage | undefined
let version = 0
const listeners = new Set<() => void>()
const notify = () => {
  version++
  listeners.forEach((l) => l())
}
/** Changes whenever any tag does. */
export const getAddressBookVersion = () => version

const validSlot = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_SLOT
const validChain = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0
/** The valid, distinct network ids in a list, in order. */
const chainList = (v: unknown): number[] | undefined => {
  if (!Array.isArray(v)) return undefined
  const ids = [...new Set(v.filter(validChain))]
  return ids.length ? ids : undefined
}

/** Whether a tag applies on a network: every tag does when no network is given, else a tag without a list applies everywhere. */
const inScope = (tag: AddressTag, chainId?: number) => chainId === undefined || tag.chains === undefined || tag.chains.includes(chainId)
const cleanLabel = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, MAX_LABEL) : '')

/** Every entry, local and global, with the local one where both exist. */
function view(): Map<string, AddressTag> {
  return new Map([...globalTags, ...tags])
}

/** The lowest slot no other address uses, page entries included. */
function freeSlot(exceptKey?: string): number {
  const used = new Set<number>()
  for (const [k, t] of new Map([...view(), ...pageTags])) if (k !== exceptKey && t.slot !== undefined) used.add(t.slot)
  let n = 0
  while (used.has(n)) n++
  return n
}

/** A stored tag as it is kept, or undefined when it has neither a label nor a color. */
function tagFromRaw(raw: unknown): AddressTag | undefined {
  const r = (raw ?? {}) as { label?: unknown; slot?: unknown; chains?: unknown; chainId?: unknown }
  const label = cleanLabel(r.label)
  const slot = validSlot(r.slot) ? r.slot : undefined
  if (!label && slot === undefined) return undefined
  const chains = chainList(r.chains) ?? (validChain(r.chainId) ? [r.chainId] : undefined)
  return { ...(label ? { label } : {}), ...(slot !== undefined ? { slot } : {}), ...(chains ? { chains } : {}) }
}

/**
 * Reads every saved tag into memory (again when the storage object changed, as in tests, or another tab
 * wrote). Tags saved by earlier versions chose a named color: they become highlighted and get a slot, and a
 * slot that two tags claim goes to the first, the other getting a new one. Fixed tags are written back.
 */
function load(force = false) {
  let storage: Storage | undefined
  try {
    storage = localStorage
  } catch {
    storage = undefined
  }
  if (!force && loadedFrom === storage && storage !== undefined) return
  loadedFrom = storage
  tags.clear()
  globalTags.clear()
  if (!storage) return
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i)
      if (!k?.startsWith(GLOBAL_PREFIX)) continue
      const tag = tagFromRaw(JSON.parse(storage.getItem(k) ?? 'null'))
      if (tag) globalTags.set(k.slice(GLOBAL_PREFIX.length), tag)
    }
  } catch {
    // An unreadable mirror is read again from the sheet.
  }
  const needSlot: string[] = []
  try {
    const keys: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i)
      if (k?.startsWith(PREFIX)) keys.push(k)
    }
    keys.sort()
    const taken = new Set<number>()
    for (const k of keys) {
      let raw: { label?: unknown; slot?: unknown; color?: unknown; chains?: unknown; chainId?: unknown } = {}
      try {
        raw = JSON.parse(storage.getItem(k) ?? 'null') ?? {}
      } catch {
        continue
      }
      const address = k.slice(PREFIX.length)
      const label = cleanLabel(raw.label)
      const highlighted = validSlot(raw.slot) || typeof raw.color === 'string'
      if (!label && !highlighted) continue
      const chains = chainList(raw.chains) ?? (validChain(raw.chainId) ? [raw.chainId] : undefined)
      const chain = chains ? { chains } : {}
      if (validSlot(raw.slot) && !taken.has(raw.slot)) {
        taken.add(raw.slot)
        tags.set(address, { ...(label ? { label } : {}), slot: raw.slot, ...chain })
      } else {
        tags.set(address, { ...(label ? { label } : {}), ...chain })
        if (highlighted) needSlot.push(address)
      }
    }
    for (const address of needSlot) {
      const slot = freeSlot(address)
      tags.set(address, { ...tags.get(address), slot })
      storage.setItem(`${PREFIX}${address}`, JSON.stringify(tags.get(address)))
    }
  } catch {
    // Storage unavailable or full: what was read still applies.
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === null || e.key.startsWith(PREFIX) || e.key.startsWith(GLOBAL_PREFIX)) {
      load(true)
      notify()
    }
  })
}

/** The tag of an address on a network (every network when none is given). */
export function getAddressTag(address: string, chainId?: number): AddressTag | undefined {
  load()
  const k = address.toLowerCase()
  const tag = pageTags.get(k) ?? tags.get(k) ?? globalTags.get(k)
  return tag && inScope(tag, chainId) ? tag : undefined
}

/** The entry chosen for the transaction page only, if any. */
export const getPageTag = (address: string): AddressTag | undefined => pageTags.get(address.toLowerCase())

/**
 * Sets an address's label and/or highlight for the transaction page only. Nothing is saved: the entry is dropped by
 * `clearPageTags`, which the transaction page calls when it is left or shows another transaction.
 */
export function setPageTag(address: string, input: { label?: string; highlight?: boolean; chains?: number[] }) {
  const k = address.toLowerCase()
  const label = cleanLabel(input.label)
  const slot = input.highlight ? pageTags.get(k)?.slot ?? tags.get(k)?.slot ?? globalTags.get(k)?.slot ?? freeSlot(k) : undefined
  const chains = chainList(input.chains)
  const chain = chains ? { chains } : {}
  const tag: AddressTag | undefined = label || slot !== undefined ? { ...(label ? { label } : {}), ...(slot !== undefined ? { slot } : {}), ...chain } : undefined
  if (tag) pageTags.set(k, tag)
  else pageTags.delete(k)
  notify()
}

/** Drops every entry chosen for the transaction page. */
export function clearPageTags() {
  if (pageTags.size === 0) return
  pageTags.clear()
  notify()
}

/** Where an address's entry is kept: this browser, the shared sheet, or nowhere. */
export function scopeOfAddress(address: string): TagScope | undefined {
  load()
  const k = address.toLowerCase()
  if (tags.has(k)) return 'local'
  return globalTags.has(k) ? 'global' : undefined
}

/**
 * Saves a label and/or the highlight for an address in this browser; with neither, the local tag is removed. Turning
 * the highlight on gives the address the lowest color slot nobody uses; an address that is already highlighted keeps
 * its color. Turning it off frees the color for the next address. `chains` lists the networks the tag applies on;
 * left out, it applies on every network. Shared entries are changed with `commitAddressTag`.
 */
export function saveAddressTag(address: string, input: { label?: string; highlight?: boolean; chains?: number[] }) {
  load()
  const k = address.toLowerCase()
  const label = cleanLabel(input.label)
  const slot = input.highlight ? tags.get(k)?.slot ?? freeSlot(k) : undefined
  const chains = chainList(input.chains)
  const chain = chains ? { chains } : {}
  const tag: AddressTag | undefined = label || slot !== undefined ? { ...(label ? { label } : {}), ...(slot !== undefined ? { slot } : {}), ...chain } : undefined
  try {
    if (tag) localStorage.setItem(`${PREFIX}${k}`, JSON.stringify(tag))
    else localStorage.removeItem(`${PREFIX}${k}`)
  } catch {
    // Storage full or unavailable: the tag still applies until the page is closed.
  }
  if (tag) tags.set(k, tag)
  else tags.delete(k)
  notify()
}

export const removeAddressTag = (address: string) => saveAddressTag(address, {})

// The shared sheet. Global entries are read from it every SYNC_MS and when the page comes back into view, so another
// client's change shows up within that time. Changing a global entry needs the sheet token, asked for each change
// (see sheet-token.ts); each write returns the whole sheet as it now is, which replaces this browser's copy.
const SYNC_MS = 15_000
const ABI_EVERY = 4
// Sequence numbers keep a read that started before a write from overwriting that write's result.
let requestSeq = 0
let lastWriteSeq = 0
let syncStarted = false

const errorText = sheetErrorText
const setSyncError = setSheetError
/** Why the last read or write to the shared sheet failed, or undefined when the last one worked. */
export const useAddressBookSyncError = useSheetError

/** Replaces the global entries with the rows the sheet holds, and mirrors them into localStorage. */
function applyRows(rows: SheetRow[]) {
  load()
  globalTags.clear()
  for (const r of rows) {
    globalTags.set(r.address, {
      ...(r.label ? { label: r.label } : {}),
      ...(r.slot !== undefined ? { slot: r.slot } : {}),
      ...(r.chains ? { chains: r.chains } : {}),
    })
  }
  try {
    const stale: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k?.startsWith(GLOBAL_PREFIX)) stale.push(k)
    }
    stale.forEach((k) => localStorage.removeItem(k))
    for (const [address, tag] of globalTags) localStorage.setItem(`${GLOBAL_PREFIX}${address}`, JSON.stringify(tag))
    // A local entry for an address the sheet now has is the same entry in two places: the shared one stays.
    for (const address of [...tags.keys()]) {
      if (globalTags.has(address)) {
        tags.delete(address)
        localStorage.removeItem(`${PREFIX}${address}`)
      }
    }
    // A local color that the sheet has given to another address moves to a free one, so no two addresses share a color.
    const globalSlots = new Set(rows.map((r) => r.slot).filter((s): s is number => s !== undefined))
    for (const [address, tag] of [...tags]) {
      if (tag.slot !== undefined && globalSlots.has(tag.slot)) {
        const moved = { ...tag, slot: freeSlot(address) }
        tags.set(address, moved)
        localStorage.setItem(`${PREFIX}${address}`, JSON.stringify(moved))
      }
    }
  } catch {
    // Storage unavailable or full: the entries still apply until the page is closed.
  }
  notify()
}

/** Writes global changes to the sheet with the token the user typed, and applies the sheet's answer. */
async function writeGlobal(rows: SheetRow[], token: string) {
  const seq = ++requestSeq
  const all = await writeRows(rows, token)
  if (seq > lastWriteSeq) {
    lastWriteSeq = seq
    applyRows(all)
  }
  setSyncError(undefined)
}

/**
 * Saves an address's label and/or highlight in this browser or in the shared sheet, and moves it between the two
 * when the scope changes. Any change that touches the shared sheet asks for the token first; without it nothing
 * changes. Resolves to false when the change did not happen (no token, or the sheet refused it).
 */
export async function commitAddressTag(address: string, input: { label?: string; highlight?: boolean; chains?: number[]; scope: TagScope }): Promise<boolean> {
  const k = address.toLowerCase()
  const hasTag = Boolean(cleanLabel(input.label) || input.highlight)
  const goesGlobal = hasTag && input.scope === 'global'
  if (!goesGlobal && scopeOfAddress(k) !== 'global') {
    saveAddressTag(address, input)
    return true
  }
  const token = sheetEnabled ? await requestSheetToken() : undefined
  if (!token) return false
  try {
    if (goesGlobal) {
      const label = cleanLabel(input.label)
      const slot = input.highlight ? globalTags.get(k)?.slot ?? freeSlot(k) : undefined
      const chains = chainList(input.chains)
      await writeGlobal([{ address: k, ...(label ? { label } : {}), ...(slot !== undefined ? { slot } : {}), ...(chains ? { chains } : {}) }], token)
    } else {
      await writeGlobal([{ address: k }], token)
      if (hasTag) saveAddressTag(address, input)
    }
    return true
  } catch (e) {
    const message = errorText(e)
    setSyncError(message === 'unauthorized' ? 'The token is not correct.' : message)
    return false
  }
}

/**
 * Reads the shared sheet. A read that started before a write finished is dropped, so it cannot undo that write.
 */
export async function refreshAddressBook() {
  if (!sheetEnabled) return
  const seq = ++requestSeq
  try {
    const rows = await fetchRows()
    if (seq <= lastWriteSeq) return
    applyRows(rows)
    setSyncError(undefined)
  } catch (e) {
    setSyncError(errorText(e))
  }
}

/** Starts reading the sheet now, every SYNC_MS, and whenever the page is shown again. Does nothing without a sheet. */
export function startAddressBookSync() {
  if (!sheetEnabled || syncStarted || typeof document === 'undefined') return
  syncStarted = true
  // The ABI library can be much larger than the address book, so it is read every ABI_EVERY address-book reads.
  let ticks = 0
  const readAll = () => {
    void refreshAddressBook()
    if (ticks++ % ABI_EVERY === 0) void refreshAbiLibrary()
    // The pool whitelist is read only while a page shows it (that page also reads it when it opens).
    if (poolWhitelistWatched()) void refreshPoolWhitelist()
  }
  readAll()
  setInterval(() => {
    if (document.visibilityState !== 'hidden') readAll()
  }, SYNC_MS)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') readAll()
  })
}

/**
 * Every tagged address, ordered by label then address, with where each is kept. With a network, the accounts and
 * the contracts tagged on that network; without one, everything.
 */
export function listAddressTags(chainId?: number): { address: string; tag: AddressTag; scope: TagScope }[] {
  load()
  return [...view().entries()]
    .filter(([, tag]) => inScope(tag, chainId))
    .map(([address, tag]) => ({ address, tag, scope: tags.has(address) ? 'local' as const : 'global' as const }))
    .sort((a, b) => Number(!a.tag.label) - Number(!b.tag.label) || (a.tag.label ?? '').localeCompare(b.tag.label ?? '') || a.address.localeCompare(b.address))
}

export function subscribeAddressBook(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Re-renders the caller whenever any tag changes; the value is meant for memo deps (for a list of all tags). */
export const useAddressBookVersion = () => useSyncExternalStore(subscribeAddressBook, getAddressBookVersion)

/** The tag of an address on a network, re-read when any tag changes; the same object until that address's tag changes. */
export const useAddressTag = (address: string, chainId?: number): AddressTag | undefined =>
  useSyncExternalStore(subscribeAddressBook, () => getAddressTag(address, chainId))

/** A color that depends only on the address: the same address gets the same color everywhere (another address may collide). */
export function addressColor(address: string): string {
  let h = 0x811c9dc5
  for (const ch of address.toLowerCase()) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0
  const lightness = [62, 70, 54][(h >>> 9) % 3]
  return `oklch(${lightness}% 0.14 ${h % 360})`
}

// The switch that gives every address its own color, not only the highlighted ones. Off by default. A viewer's
// preference, kept in this browser (`addr-auto-color` in localStorage).
const AUTO_COLOR_KEY = 'addr-auto-color'
const readAutoColor = () => {
  try {
    return localStorage.getItem(AUTO_COLOR_KEY) === '1'
  } catch {
    return false
  }
}
let autoColor = readAutoColor()
const autoListeners = new Set<() => void>()
export const getAutoColor = () => autoColor
export function setAutoColor(on: boolean) {
  autoColor = on
  try {
    if (on) localStorage.setItem(AUTO_COLOR_KEY, '1')
    else localStorage.removeItem(AUTO_COLOR_KEY)
  } catch {
    // Storage unavailable: the switch holds until the page is closed.
  }
  autoListeners.forEach((l) => l())
}
const subscribeAutoColor = (listener: () => void) => {
  autoListeners.add(listener)
  return () => { autoListeners.delete(listener) }
}
export const useAutoColor = () => useSyncExternalStore(subscribeAutoColor, getAutoColor)

/** The color an address shows: its highlight color if it has one, else its own color when the switch is on. */
export const useAddressColor = (address: string, chainId?: number): string | undefined => {
  const slot = useAddressTag(address, chainId)?.slot
  const auto = useAutoColor()
  return colorCss(slot) ?? (auto ? addressColor(address) : undefined)
}
