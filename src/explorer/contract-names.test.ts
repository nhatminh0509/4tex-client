import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAddress } from 'viem'
import { forgetNames, getNamesVersion, nameLabel, readName, saveName, subscribeNames } from './contract-names'

const ADDR = getAddress('0x00000000000000000000000000000000000000aa')
const IMPL = getAddress('0x00000000000000000000000000000000000000bb')
const DAY = 24 * 60 * 60 * 1000

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(1_000_000_000_000)
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() { return data.size },
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('contract name cache', () => {
  it('remembers a name per chain and address, whatever the address spelling', () => {
    saveName(8453, ADDR, { name: 'FiatTokenProxy', source: 'sourcify' })
    expect(readName(8453, ADDR)?.name).toBe('FiatTokenProxy')
    expect(readName(8453, ADDR.toLowerCase())?.name).toBe('FiatTokenProxy')
    expect(readName(1, ADDR)).toBeUndefined()
  })

  it('keeps a found name for 30 days and a "none found" answer for one day', () => {
    saveName(8453, ADDR, { name: 'Vault' })
    saveName(8453, IMPL, { tokenChecked: true })
    vi.advanceTimersByTime(2 * DAY)
    expect(readName(8453, ADDR)?.name).toBe('Vault')
    expect(readName(8453, IMPL)).toBeUndefined()
    vi.advanceTimersByTime(29 * DAY)
    expect(readName(8453, ADDR)).toBeUndefined()
  })

  it('tells subscribers when a name is learned', () => {
    let calls = 0
    const stop = subscribeNames(() => { calls++ })
    const before = getNamesVersion()
    saveName(1, ADDR, { name: 'X' })
    stop()
    saveName(1, ADDR, { name: 'Y' })
    expect(calls).toBe(1)
    expect(getNamesVersion()).toBe(before + 2)
  })

  it('ignores damaged entries', () => {
    localStorage.setItem(`contract-name:1:${ADDR.toLowerCase()}`, '{nope')
    expect(readName(1, ADDR)).toBeUndefined()
    localStorage.setItem(`contract-name:1:${ADDR.toLowerCase()}`, '{"name":"No time"}')
    expect(readName(1, ADDR)).toBeUndefined()
  })

  it('drops the oldest entries when the cache grows too large', () => {
    for (let i = 1; i <= 1600; i++) {
      vi.setSystemTime(1_000_000_000_000 + i)
      saveName(1, `0x${i.toString(16).padStart(40, '0')}`, { name: `n${i}` })
    }
    expect(localStorage.length).toBeLessThanOrEqual(1500)
    expect(readName(1, `0x${(1600).toString(16).padStart(40, '0')}`)?.name).toBe('n1600')
    expect(readName(1, `0x${(1).toString(16).padStart(40, '0')}`)).toBeUndefined()
  })
})

describe('forgetNames', () => {
  it('drops the remembered names of the given addresses only, and tells subscribers once', () => {
    saveName(8453, ADDR, { name: 'A' })
    saveName(8453, IMPL, { name: 'B' })
    saveName(1, ADDR, { name: 'Other chain' })
    let calls = 0
    const stop = subscribeNames(() => { calls++ })
    forgetNames(8453, [ADDR.toLowerCase(), IMPL])
    stop()
    expect(calls).toBe(1)
    expect(readName(8453, ADDR)).toBeUndefined()
    expect(readName(8453, IMPL)).toBeUndefined()
    expect(readName(1, ADDR)?.name).toBe('Other chain')
  })
})

describe('nameLabel', () => {
  it('shows a proxy with its implementation, and a proxy no explorer knows by its implementation', () => {
    const at = 0
    expect(nameLabel(undefined)).toBeUndefined()
    expect(nameLabel({ at })).toBeUndefined()
    expect(nameLabel({ name: 'Vault', at })).toBe('Vault')
    expect(nameLabel({ name: 'FiatTokenProxy', implementationName: 'FiatTokenV2_2', at })).toBe('FiatTokenProxy → FiatTokenV2_2')
    expect(nameLabel({ name: 'Same', implementationName: 'Same', at })).toBe('Same')
    expect(nameLabel({ implementationName: 'FiatTokenV2_2', at })).toBe('Proxy → FiatTokenV2_2')
  })
})
