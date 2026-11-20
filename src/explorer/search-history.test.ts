import { describe, expect, it } from 'vitest'
import { HISTORY_LIMIT, withEntry, type SearchEntry } from './search-history'

const at = (query: string, chainId = 8453): SearchEntry => ({ query, chainId })

describe('withEntry', () => {
  it('puts the newest search first and drops an older repeat of it', () => {
    const list = [at('0xaaa'), at('0xbbb')]
    expect(withEntry(list, at('0xBBB'))).toEqual([at('0xBBB'), at('0xaaa')])
  })

  it('keeps the same text on another chain as a separate search', () => {
    expect(withEntry([at('0xaaa', 1)], at('0xaaa', 8453))).toEqual([at('0xaaa', 8453), at('0xaaa', 1)])
  })

  it('keeps only the newest HISTORY_LIMIT searches', () => {
    const full = Array.from({ length: HISTORY_LIMIT }, (_, i) => at(`0x${i}`))
    const next = withEntry(full, at('0xnew'))
    expect(next).toHaveLength(HISTORY_LIMIT)
    expect(next[0]).toEqual(at('0xnew'))
    expect(next.some((e) => e.query === `0x${HISTORY_LIMIT - 1}`)).toBe(false)
  })
})
