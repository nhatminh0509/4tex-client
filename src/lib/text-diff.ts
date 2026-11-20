/** One line of a comparison: kept from both texts, only in the new text (added), or only in the old one (removed). */
export type DiffLine = { kind: 'same' | 'added' | 'removed'; text: string }

export type DiffSummary = { same: number; added: number; removed: number }

/**
 * Compares two texts line by line with a longest common subsequence. Lines the two texts share at the start and the
 * end are kept without a table, so a long text with a small change stays cheap to compare.
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before === '' ? [] : before.split('\n')
  const b = after === '' ? [] : after.split('\n')

  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--
    endB--
  }

  const lines: DiffLine[] = a.slice(0, start).map((text) => ({ kind: 'same', text }))
  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)
  const n = midA.length
  const m = midB.length

  // lcs[i][j] is the length of the common subsequence of midA[i..] and midB[j..].
  const lcs: Uint32Array[] = []
  for (let i = 0; i <= n; i++) lcs.push(new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = midA[i] === midB[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
    }
  }

  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (midA[i] === midB[j]) {
      lines.push({ kind: 'same', text: midA[i] })
      i++
      j++
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      lines.push({ kind: 'removed', text: midA[i] })
      i++
    } else {
      lines.push({ kind: 'added', text: midB[j] })
      j++
    }
  }
  for (; i < n; i++) lines.push({ kind: 'removed', text: midA[i] })
  for (; j < m; j++) lines.push({ kind: 'added', text: midB[j] })

  for (let k = endA; k < a.length; k++) lines.push({ kind: 'same', text: a[k] })
  return lines
}

export function summarizeDiff(lines: DiffLine[]): DiffSummary {
  const summary: DiffSummary = { same: 0, added: 0, removed: 0 }
  for (const line of lines) summary[line.kind]++
  return summary
}

/** One side of a changed line: the text before the change, the changed part, and the text after it. */
export type LineChange = { head: string; mark: string; tail: string }

/**
 * Splits a changed line pair into the parts they share at the start and the end, and the part that differs on each
 * side. The shared parts never overlap, so a pure insertion leaves an empty `mark` on the side it is missing from.
 */
export function changedParts(before: string, after: string): { before: LineChange; after: LineChange } {
  let head = 0
  while (head < before.length && head < after.length && before[head] === after[head]) head++
  let tail = 0
  while (
    tail < before.length - head &&
    tail < after.length - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) tail++
  const part = (text: string): LineChange => ({
    head: text.slice(0, head),
    mark: text.slice(head, text.length - tail),
    tail: text.slice(text.length - tail),
  })
  return { before: part(before), after: part(after) }
}

/**
 * One row of the side-by-side view. A line kept from both texts shows on both sides; a removed line is paired with
 * the added line in the same position of its change block, so each changed line shares a row; a line left without a
 * partner shows on its own side only. Each side carries its line number in its text.
 */
export type DiffRow =
  | { kind: 'same'; before: number; after: number; text: string }
  | { kind: 'changed'; before: number; after: number; beforeText: string; afterText: string }
  | { kind: 'removed'; before: number; text: string }
  | { kind: 'added'; after: number; text: string }

export function diffRows(lines: DiffLine[]): DiffRow[] {
  const rows: DiffRow[] = []
  let before = 1
  let after = 1
  let i = 0
  while (i < lines.length) {
    if (lines[i].kind === 'same') {
      rows.push({ kind: 'same', before: before++, after: after++, text: lines[i].text })
      i++
      continue
    }
    const removed: string[] = []
    const added: string[] = []
    while (i < lines.length && lines[i].kind === 'removed') removed.push(lines[i++].text)
    while (i < lines.length && lines[i].kind === 'added') added.push(lines[i++].text)
    const paired = Math.min(removed.length, added.length)
    for (let k = 0; k < paired; k++) {
      rows.push({ kind: 'changed', before: before++, after: after++, beforeText: removed[k], afterText: added[k] })
    }
    for (let k = paired; k < removed.length; k++) rows.push({ kind: 'removed', before: before++, text: removed[k] })
    for (let k = paired; k < added.length; k++) rows.push({ kind: 'added', after: after++, text: added[k] })
  }
  return rows
}

