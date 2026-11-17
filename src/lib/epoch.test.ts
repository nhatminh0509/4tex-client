import { describe, expect, it } from 'vitest'
import { momentOfDate, momentOfInput, momentOfTimestamp, relativeTo } from './epoch'

describe('momentOfInput', () => {
  it('reads a timestamp or a date from the same input', () => {
    expect(momentOfInput('1700000000')).toMatchObject({ seconds: 1700000000 })
    expect(momentOfInput('2023-11-14T22:13:20Z')).toMatchObject({ seconds: 1700000000 })
    expect(momentOfInput('not a date')).toBeUndefined()
  })
})

describe('relativeTo', () => {
  const now = Date.parse('2023-11-17T00:00:00Z')
  const at = (iso: string) => momentOfDate(iso)!

  it('says how far a moment is from now, in the largest unit that fits', () => {
    expect(relativeTo(at('2023-11-14T00:00:00Z'), now)).toBe('3 days ago')
    expect(relativeTo(at('2023-11-20T00:00:00Z'), now)).toBe('in 3 days')
    expect(relativeTo(at('2023-11-16T00:00:00Z'), now)).toBe('yesterday')
    expect(relativeTo(at('2023-11-17T02:00:00Z'), now)).toBe('in 2 hours')
    expect(relativeTo(at('2023-11-17T00:00:00Z'), now)).toBe('now')
  })
})

describe('momentOfTimestamp', () => {
  it('reads a number of seconds', () => {
    expect(momentOfTimestamp('1700000000')).toEqual({
      seconds: 1700000000,
      millis: 1700000000000,
      utc: '2023-11-14T22:13:20.000Z',
      local: expect.any(String),
    })
  })

  it('reads a number of milliseconds when it is large enough', () => {
    expect(momentOfTimestamp('1700000000123')).toMatchObject({ seconds: 1700000000, millis: 1700000000123, utc: '2023-11-14T22:13:20.123Z' })
  })

  it('reads 0 as the epoch and negative values before it', () => {
    expect(momentOfTimestamp('0')).toMatchObject({ seconds: 0, utc: '1970-01-01T00:00:00.000Z' })
    expect(momentOfTimestamp('-1')).toMatchObject({ seconds: -1, utc: '1969-12-31T23:59:59.000Z' })
  })

  it('rejects text that is not a whole number', () => {
    expect(momentOfTimestamp('')).toBeUndefined()
    expect(momentOfTimestamp('12.5')).toBeUndefined()
    expect(momentOfTimestamp('abc')).toBeUndefined()
  })
})

describe('momentOfDate', () => {
  it('reads an ISO date with a zone', () => {
    expect(momentOfDate('2023-11-14T22:13:20Z')).toMatchObject({ seconds: 1700000000, millis: 1700000000000 })
  })

  it('rejects text that is not a date', () => {
    expect(momentOfDate('')).toBeUndefined()
    expect(momentOfDate('not a date')).toBeUndefined()
  })
})
