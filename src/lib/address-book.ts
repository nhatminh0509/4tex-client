import { useSyncExternalStore } from 'react'

// Labels and highlights the user gives to addresses, kept in this browser (`addr-tag:<address>` in
// localStorage). An account (an address with no code) is the same account on every network, so its tag applies
// everywhere. The user chooses where a tag applies: every network, or a list of networks (`chains`), since the same
// contract address can hold different code on another network. Tags saved before this with a single `chainId`
// apply on that network; tags without one apply everywhere.
//
// A highlighted address gets a color of its own. The user does not pick it: every highlighted address is
// given its own "slot", the lowest number nobody else uses, and a slot is a color. So no two highlighted
// addresses ever share a color, on any page, and an address keeps its color from one visit to the next.
const PREFIX = 'addr-tag:'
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

const tags = new Map<string, AddressTag>()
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

/** The lowest slot no other address uses. */
function freeSlot(exceptKey?: string): number {
  const used = new Set<number>()
  for (const [k, t] of tags) if (k !== exceptKey && t.slot !== undefined) used.add(t.slot)
  let n = 0
  while (used.has(n)) n++
  return n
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
  if (!storage) return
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
    if (e.key === null || e.key.startsWith(PREFIX)) {
      load(true)
      notify()
    }
  })
}

/** The tag of an address on a network (every network when none is given). */
export function getAddressTag(address: string, chainId?: number): AddressTag | undefined {
  load()
  const tag = tags.get(address.toLowerCase())
  return tag && inScope(tag, chainId) ? tag : undefined
}

/**
 * Saves a label and/or the highlight for an address; with neither, the tag is removed. Turning the highlight
 * on gives the address the lowest color slot nobody uses; an address that is already highlighted keeps its
 * color. Turning it off frees the color for the next address. `chains` lists the networks the tag applies on; left
 * out, it applies on every network.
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

/**
 * Every tagged address, ordered by label then address. With a network, the accounts and the contracts tagged on
 * that network; without one, everything.
 */
export function listAddressTags(chainId?: number): { address: string; tag: AddressTag }[] {
  load()
  return [...tags.entries()]
    .filter(([, tag]) => inScope(tag, chainId))
    .map(([address, tag]) => ({ address, tag }))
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
