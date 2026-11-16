import { describe, expect, it } from 'vitest'
import { TX_CACHE_MS, confirmationsOf, txStaleTime } from './load-tx'

describe('txStaleTime', () => {
  it('keeps a mined transaction for five minutes and never treats anything else as fresh', () => {
    expect(TX_CACHE_MS).toBe(300_000)
    expect(txStaleTime('mined')).toBe(TX_CACHE_MS)
    expect(txStaleTime('pending')).toBe(0)
    expect(txStaleTime('not-found')).toBe(0)
    expect(txStaleTime('invalid')).toBe(0)
    expect(txStaleTime(undefined)).toBe(0)
  })
})

describe('confirmationsOf', () => {
  it('counts the transaction block itself, and at least one once it is mined', () => {
    expect(confirmationsOf(undefined, 100n)).toBeUndefined()
    expect(confirmationsOf(100n, 100n)).toBe(1n)
    expect(confirmationsOf(150n, 100n)).toBe(51n)
    // The cached newest block can be older than a transaction mined after it was read.
    expect(confirmationsOf(90n, 100n)).toBe(1n)
  })
})
