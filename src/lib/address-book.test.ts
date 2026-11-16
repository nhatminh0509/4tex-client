import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_LABEL, colorCss, commitAddressTag, getAddressBookVersion, getAddressTag, listAddressTags, removeAddressTag, saveAddressTag,
  scopeOfAddress, slotHue, subscribeAddressBook,
} from './address-book'

const A = '0x00000000000000000000000000000000000000AA'
const B = '0x00000000000000000000000000000000000000bb'
const C = '0x00000000000000000000000000000000000000cc'
const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}`

function stubStorage() {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() { return data.size },
  })
  return data
}

beforeEach(() => { stubStorage() })
afterEach(() => vi.unstubAllGlobals())

describe('page-only tags', () => {
  it('apply on the page without being saved, and are dropped by clearPageTags', async () => {
    const data = stubStorage()
    const { setPageTag, clearPageTags, getPageTag } = await import('./address-book')
    setPageTag(A, { label: 'Router', highlight: true })
    expect(getAddressTag(A)).toEqual({ label: 'Router', slot: 0 })
    expect(getPageTag(A)).toEqual({ label: 'Router', slot: 0 })
    expect(scopeOfAddress(A)).toBeUndefined()
    expect([...data.keys()]).toEqual([])
    clearPageTags()
    expect(getAddressTag(A)).toBeUndefined()
  })

  it('sit over a saved tag for the same address, and go back to it when cleared', async () => {
    stubStorage()
    const { setPageTag, clearPageTags } = await import('./address-book')
    saveAddressTag(A, { label: 'Saved' })
    setPageTag(A, { label: 'Page' })
    expect(getAddressTag(A)).toEqual({ label: 'Page' })
    clearPageTags()
    expect(getAddressTag(A)).toEqual({ label: 'Saved' })
  })
})

describe('address book', () => {
  it('keeps a label and a highlight per address, whatever the address spelling', () => {
    saveAddressTag(A, { label: '  Treasury ', highlight: true })
    expect(getAddressTag(A.toLowerCase())).toEqual({ label: 'Treasury', slot: 0 })
    expect(getAddressTag(B)).toBeUndefined()
  })

  it('allows a label alone or a highlight alone, and removes the tag when both are off', () => {
    saveAddressTag(A, { label: 'Bot' })
    expect(getAddressTag(A)).toEqual({ label: 'Bot' })
    saveAddressTag(A, { highlight: true })
    expect(getAddressTag(A)).toEqual({ slot: 0 })
    saveAddressTag(A, { label: '   ' })
    expect(getAddressTag(A)).toBeUndefined()
    expect(localStorage.length).toBe(0)
  })

  it('bounds the label', () => {
    saveAddressTag(A, { label: 'x'.repeat(200) })
    expect(getAddressTag(A)?.label).toHaveLength(MAX_LABEL)
  })

  it('returns the same object until that address changes, so a view can compare it cheaply', () => {
    saveAddressTag(A, { label: 'One' })
    const first = getAddressTag(A)
    saveAddressTag(B, { label: 'Two' })
    expect(getAddressTag(A)).toBe(first)
    saveAddressTag(A, { label: 'Three' })
    expect(getAddressTag(A)).not.toBe(first)
  })

  it('tells subscribers when a tag changes or is removed', () => {
    let calls = 0
    const stop = subscribeAddressBook(() => { calls++ })
    saveAddressTag(A, { label: 'One' })
    removeAddressTag(A)
    stop()
    saveAddressTag(A, { label: 'Two' })
    expect(calls).toBe(2)
  })

  it('has a version that changes with every save and removal, for views that list all tags', () => {
    const before = getAddressBookVersion()
    saveAddressTag(A, { label: 'One' })
    saveAddressTag(A, { label: 'Two' })
    removeAddressTag(A)
    expect(getAddressBookVersion()).toBe(before + 3)
  })

  it('lists tagged addresses by label, those without a label last', () => {
    saveAddressTag(B, { label: 'Alpha' })
    saveAddressTag(A, { label: 'Beta' })
    saveAddressTag(C, { highlight: true })
    expect(listAddressTags().map((e) => e.tag.label ?? '(highlight only)')).toEqual(['Alpha', 'Beta', '(highlight only)'])
  })
})

describe('unique colors', () => {
  it('gives every highlighted address its own color, the lowest one nobody uses', () => {
    saveAddressTag(A, { highlight: true })
    saveAddressTag(B, { highlight: true })
    saveAddressTag(C, { label: 'No color', highlight: false })
    expect(getAddressTag(A)?.slot).toBe(0)
    expect(getAddressTag(B)?.slot).toBe(1)
    expect(getAddressTag(C)?.slot).toBeUndefined()
    const many = Array.from({ length: 40 }, (_, i) => addr(i + 1))
    for (const a of many) saveAddressTag(a, { highlight: true })
    const slots = many.map((a) => getAddressTag(a)?.slot)
    expect(new Set(slots).size).toBe(many.length)
    expect(new Set(many.map((a) => colorCss(getAddressTag(a)?.slot))).size).toBe(many.length)
  })

  it('keeps an address on its color when its label changes, and when it is saved again', () => {
    saveAddressTag(A, { highlight: true })
    saveAddressTag(B, { label: 'Two', highlight: true })
    saveAddressTag(B, { label: 'Renamed', highlight: true })
    saveAddressTag(B, { label: 'Renamed', highlight: true })
    expect(getAddressTag(B)).toEqual({ label: 'Renamed', slot: 1 })
    expect(getAddressTag(A)?.slot).toBe(0)
  })

  it('frees a color when its highlight is turned off or the address is removed, and hands it to the next address', () => {
    saveAddressTag(A, { highlight: true })
    saveAddressTag(B, { highlight: true })
    saveAddressTag(A, { label: 'Plain' })
    expect(getAddressTag(A)).toEqual({ label: 'Plain' })
    saveAddressTag(C, { highlight: true })
    expect(getAddressTag(C)?.slot).toBe(0)
    removeAddressTag(B)
    saveAddressTag(A, { highlight: true })
    expect(getAddressTag(A)?.slot).toBe(1)
  })

  it('never lets the colors of other addresses move when one is added or removed', () => {
    saveAddressTag(A, { highlight: true })
    saveAddressTag(B, { highlight: true })
    saveAddressTag(C, { highlight: true })
    removeAddressTag(A)
    expect([getAddressTag(B)?.slot, getAddressTag(C)?.slot]).toEqual([1, 2])
  })

  it('spreads the first colors far apart and changes lightness once the hues start to crowd', () => {
    const hues = Array.from({ length: 8 }, (_, i) => slotHue(i))
    for (let i = 0; i < hues.length; i++) {
      for (let j = i + 1; j < hues.length; j++) {
        const d = Math.abs(hues[i] - hues[j])
        expect(Math.min(d, 360 - d)).toBeGreaterThanOrEqual(25)
      }
    }
    expect(colorCss(0)).toBe(`oklch(62% 0.17 ${slotHue(0).toFixed(1)})`)
    expect(colorCss(8)).toContain('oklch(52%')
    expect(colorCss(16)).toContain('oklch(72%')
    expect(colorCss(undefined)).toBeUndefined()
  })
})

describe('what an earlier page load saved', () => {
  it('reads saved tags and skips damaged entries', () => {
    const data = stubStorage()
    data.set(`addr-tag:${A.toLowerCase()}`, JSON.stringify({ label: 'Saved', slot: 3 }))
    data.set(`addr-tag:${B.toLowerCase()}`, '{nope')
    data.set(`addr-tag:${C.toLowerCase()}`, JSON.stringify({ label: 5 }))
    expect(getAddressTag(A)).toEqual({ label: 'Saved', slot: 3 })
    expect(getAddressTag(B)).toBeUndefined()
    expect(getAddressTag(C)).toBeUndefined()
  })

  it('turns the named colors of earlier versions into colors of their own, even when two addresses chose the same one', () => {
    const data = stubStorage()
    data.set(`addr-tag:${A.toLowerCase()}`, JSON.stringify({ label: 'Router', color: 'violet' }))
    data.set(`addr-tag:${B.toLowerCase()}`, JSON.stringify({ color: 'violet' }))
    data.set(`addr-tag:${C.toLowerCase()}`, JSON.stringify({ label: 'Plain' }))
    expect(getAddressTag(A)).toEqual({ label: 'Router', slot: 0 })
    expect(getAddressTag(B)).toEqual({ slot: 1 })
    expect(getAddressTag(C)).toEqual({ label: 'Plain' })
    // Written back, so the next load reads the same.
    expect(JSON.parse(data.get(`addr-tag:${B.toLowerCase()}`)!)).toEqual({ slot: 1 })
  })

  it('fixes a color that two saved tags claim, keeping it for the first', () => {
    const data = stubStorage()
    data.set(`addr-tag:${A.toLowerCase()}`, JSON.stringify({ slot: 2 }))
    data.set(`addr-tag:${B.toLowerCase()}`, JSON.stringify({ slot: 2 }))
    expect(getAddressTag(A)?.slot).toBe(2)
    expect(getAddressTag(B)?.slot).toBe(0)
  })
})

describe('address book by network', () => {
  it('shows an account everywhere, and a contract only on the network it was saved on', () => {
    saveAddressTag(A, { label: 'Treasury' })
    saveAddressTag(B, { label: 'Router', chains: [8453] })
    expect(getAddressTag(A, 1)).toEqual({ label: 'Treasury' })
    expect(getAddressTag(A, 8453)).toEqual({ label: 'Treasury' })
    expect(getAddressTag(B, 8453)).toEqual({ label: 'Router', chains: [8453] })
    expect(getAddressTag(B, 1)).toBeUndefined()
    // Without a network every tag is returned, as before.
    expect(getAddressTag(B)).toEqual({ label: 'Router', chains: [8453] })
  })

  it('lists the accounts and the contracts of one network, or everything', () => {
    saveAddressTag(A, { label: 'Treasury' })
    saveAddressTag(B, { label: 'Router', chains: [8453] })
    saveAddressTag(C, { label: 'Mainnet pool', chains: [1] })
    // Ordered by label: Router, Treasury; then Mainnet pool, Treasury.
    expect(listAddressTags(8453).map((e) => e.address)).toEqual([B.toLowerCase(), A.toLowerCase()])
    expect(listAddressTags(1).map((e) => e.address)).toEqual([C.toLowerCase(), A.toLowerCase()])
    expect(listAddressTags().length).toBe(3)
  })

  it('applies a tag on each network of its list, and on every network when it has no list', () => {
    saveAddressTag(A, { label: 'Treasury', chains: [1, 8453] })
    expect(getAddressTag(A, 1)).toBeDefined()
    expect(getAddressTag(A, 8453)).toBeDefined()
    expect(getAddressTag(A, 42161)).toBeUndefined()
    saveAddressTag(A, { label: 'Treasury' })
    expect(getAddressTag(A, 42161)).toEqual({ label: 'Treasury' })
  })

  it('keeps a tag saved without a network as an account', () => {
    saveAddressTag(A, { label: 'Treasury', chains: [8453] })
    saveAddressTag(A, { label: 'Treasury' })
    expect(getAddressTag(A, 1)).toEqual({ label: 'Treasury' })
  })
})

describe('address book scope', () => {
  it('saves an entry in this browser without asking for the sheet token', async () => {
    expect(await commitAddressTag(A, { label: 'Treasury', highlight: true, scope: 'local' })).toBe(true)
    expect(getAddressTag(A)).toEqual({ label: 'Treasury', slot: 0 })
    expect(scopeOfAddress(A)).toBe('local')
    expect(listAddressTags().map((e) => e.scope)).toEqual(['local'])
  })

  it('removes a local entry without asking for the sheet token', async () => {
    saveAddressTag(B, { label: 'Router' })
    expect(await commitAddressTag(B, { scope: 'local' })).toBe(true)
    expect(getAddressTag(B)).toBeUndefined()
  })
})
