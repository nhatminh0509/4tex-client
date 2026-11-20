import { describe, expect, it } from 'vitest'
import { changedParts, diffLines, diffRows, summarizeDiff } from './text-diff'

describe('diffLines', () => {
  it('marks identical texts as all kept', () => {
    expect(diffLines('a\nb', 'a\nb')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'same', text: 'b' },
    ])
  })

  it('marks a changed line as removed then added', () => {
    expect(diffLines('one\ntwo\nthree', 'one\n2\nthree')).toEqual([
      { kind: 'same', text: 'one' },
      { kind: 'removed', text: 'two' },
      { kind: 'added', text: '2' },
      { kind: 'same', text: 'three' },
    ])
  })

  it('finds lines inserted and deleted in the middle', () => {
    const lines = diffLines('a\nb\nc\nd', 'a\nc\nx\nd')
    expect(lines).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'same', text: 'c' },
      { kind: 'added', text: 'x' },
      { kind: 'same', text: 'd' },
    ])
  })

  it('treats an empty text as no lines', () => {
    expect(diffLines('', '')).toEqual([])
    expect(diffLines('', 'a')).toEqual([{ kind: 'added', text: 'a' }])
    expect(diffLines('a', '')).toEqual([{ kind: 'removed', text: 'a' }])
  })

  it('keeps the common prefix and suffix when the middle is empty on one side', () => {
    expect(diffLines('a\nb\nc', 'a\nc')).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'same', text: 'c' },
    ])
  })
})

describe('summarizeDiff', () => {
  it('counts kept, added and removed lines', () => {
    expect(summarizeDiff(diffLines('one\ntwo', 'one\n2\n3'))).toEqual({ same: 1, added: 2, removed: 1 })
  })
})

describe('changedParts', () => {
  it('marks only the characters that differ on each side', () => {
    expect(changedParts('const total = 10', 'const total = 12')).toEqual({
      before: { head: 'const total = 1', mark: '0', tail: '' },
      after: { head: 'const total = 1', mark: '2', tail: '' },
    })
  })

  it('leaves the side without the inserted text with an empty mark', () => {
    expect(changedParts('ab', 'aXb')).toEqual({
      before: { head: 'a', mark: '', tail: 'b' },
      after: { head: 'a', mark: 'X', tail: 'b' },
    })
  })

  it('does not count a shared character twice when head and tail overlap', () => {
    const parts = changedParts('aa', 'aaa')
    expect(parts.before.head + parts.before.tail).toBe('aa')
    expect(parts.after.head + parts.after.mark + parts.after.tail).toBe('aaa')
  })
})

describe('diffRows', () => {
  it('pairs the removed and added lines of a change block by position, with line numbers on each side', () => {
    expect(diffRows(diffLines('same\nadas\n123sd', 'same\nadasa\n123'))).toEqual([
      { kind: 'same', before: 1, after: 1, text: 'same' },
      { kind: 'changed', before: 2, after: 2, beforeText: 'adas', afterText: 'adasa' },
      { kind: 'changed', before: 3, after: 3, beforeText: '123sd', afterText: '123' },
    ])
  })

  it('shows an unpaired line on its own side only', () => {
    expect(diffRows(diffLines('a\nb\nc', 'a\nx'))).toEqual([
      { kind: 'same', before: 1, after: 1, text: 'a' },
      { kind: 'changed', before: 2, after: 2, beforeText: 'b', afterText: 'x' },
      { kind: 'removed', before: 3, text: 'c' },
    ])
  })

  it('numbers the added lines on the modified side', () => {
    expect(diffRows(diffLines('a', 'a\nb'))).toEqual([
      { kind: 'same', before: 1, after: 1, text: 'a' },
      { kind: 'added', after: 2, text: 'b' },
    ])
  })
})
