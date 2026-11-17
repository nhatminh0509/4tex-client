import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { frequentViews, loadToolUsage, recentViews, recordToolUse, type ToolUsage } from './tool-usage'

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

describe('recordToolUse', () => {
  it('counts each open and keeps the time of the last one', () => {
    recordToolUse('swap', 100)
    const usage = recordToolUse('swap', 200)
    recordToolUse('decode', 150)
    expect(usage.swap).toEqual({ count: 2, last: 200 })
    expect(loadToolUsage()).toEqual({ swap: { count: 2, last: 200 }, decode: { count: 1, last: 150 } })
  })

  it('reads nothing back from a corrupt or non-object value', () => {
    localStorage.setItem('tool-usage:v1', '{nope')
    expect(loadToolUsage()).toEqual({})
    localStorage.setItem('tool-usage:v1', '[1,2]')
    expect(loadToolUsage()).toEqual({})
  })
})

describe('ranking', () => {
  const usage: ToolUsage = {
    swap: { count: 5, last: 100 },
    decode: { count: 1, last: 300 },
    tx: { count: 5, last: 200 },
    rpc: { count: 2, last: 50 },
  }

  it('lists the most recently opened first', () => {
    expect(recentViews(usage, 3)).toEqual(['decode', 'tx', 'swap'])
  })

  it('lists the most often opened first, a tie going to the more recent', () => {
    expect(frequentViews(usage, 3)).toEqual(['tx', 'swap', 'rpc'])
  })

  it('is empty when nothing was opened', () => {
    expect(recentViews({}, 4)).toEqual([])
    expect(frequentViews({}, 4)).toEqual([])
  })
})
