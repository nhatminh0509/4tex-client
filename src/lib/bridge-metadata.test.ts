import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultBridgeMetadata, loadBridgeMetadata, parseBridgeMetadata, resetBridgeMetadata, saveBridgeMetadata } from './bridge-metadata'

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

const input = { name: ' My Wallet ', description: ' Test ', url: 'https://wallet.test', icon: 'https://wallet.test/icon.png' }

describe('parseBridgeMetadata', () => {
  it('trims the fields and turns the icon into the icons list', () => {
    expect(parseBridgeMetadata(input)).toEqual({
      ok: true,
      metadata: { name: 'My Wallet', description: 'Test', url: 'https://wallet.test', icons: ['https://wallet.test/icon.png'] },
    })
    expect(parseBridgeMetadata({ ...input, icon: '' })).toMatchObject({ ok: true, metadata: { icons: [] } })
  })

  it('refuses an empty or long name, and a URL or icon that is not http(s)', () => {
    expect(parseBridgeMetadata({ ...input, name: '  ' })).toMatchObject({ ok: false })
    expect(parseBridgeMetadata({ ...input, name: 'x'.repeat(65) })).toMatchObject({ ok: false })
    expect(parseBridgeMetadata({ ...input, url: 'javascript:alert(1)' })).toMatchObject({ ok: false })
    expect(parseBridgeMetadata({ ...input, url: 'wallet.test' })).toMatchObject({ ok: false })
    expect(parseBridgeMetadata({ ...input, icon: 'data:image/png;base64,AAAA' })).toMatchObject({ ok: false })
  })
})

describe('saved metadata', () => {
  it('reads back what was saved, and the default after a reset', () => {
    expect(loadBridgeMetadata()).toEqual(defaultBridgeMetadata())
    const parsed = parseBridgeMetadata(input)
    if (!parsed.ok) throw new Error('expected valid metadata')
    saveBridgeMetadata(parsed.metadata)
    expect(loadBridgeMetadata()).toEqual(parsed.metadata)
    expect(resetBridgeMetadata()).toEqual(defaultBridgeMetadata())
    expect(loadBridgeMetadata()).toEqual(defaultBridgeMetadata())
  })

  it('falls back to the default on a corrupt or invalid saved value', () => {
    localStorage.setItem('bridge-wallet-metadata', '{nope')
    expect(loadBridgeMetadata()).toEqual(defaultBridgeMetadata())
    localStorage.setItem('bridge-wallet-metadata', JSON.stringify({ name: 'x', url: 'ftp://x', icons: [] }))
    expect(loadBridgeMetadata()).toEqual(defaultBridgeMetadata())
  })
})
