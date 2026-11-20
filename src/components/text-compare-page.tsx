import { useId, useMemo, useState } from 'react'
import { changedParts, diffLines, diffRows, summarizeDiff, type DiffRow, type LineChange } from '../lib/text-diff'
import { useT } from '../lib/i18n'

type Tone = 'same' | 'removed' | 'added' | 'blank'
type Cell = { no?: number; change?: LineChange; tone: Tone }

const BLANK: Cell = { tone: 'blank' }
const plain = (text: string): LineChange => ({ head: text, mark: '', tail: '' })

/** The two cells of a row: the original side on the left, the changed side on the right. */
function cellsOf(row: DiffRow): [Cell, Cell] {
  switch (row.kind) {
    case 'same':
      return [{ no: row.before, change: plain(row.text), tone: 'same' }, { no: row.after, change: plain(row.text), tone: 'same' }]
    case 'changed': {
      const parts = changedParts(row.beforeText, row.afterText)
      return [{ no: row.before, change: parts.before, tone: 'removed' }, { no: row.after, change: parts.after, tone: 'added' }]
    }
    case 'removed':
      return [{ no: row.before, change: plain(row.text), tone: 'removed' }, BLANK]
    case 'added':
      return [BLANK, { no: row.after, change: plain(row.text), tone: 'added' }]
  }
}

function Side({ cell }: { cell: Cell }) {
  const { change } = cell
  const empty = !change || !(change.head || change.mark || change.tail)
  return (
    <div className={`diff-side diff-${cell.tone}`}>
      <span className="diff-no" aria-hidden="true">{cell.no ?? ''}</span>
      <span className="diff-text">
        {empty ? ' ' : (
          <>
            {change.head}
            {change.mark && <mark className="diff-mark">{change.mark}</mark>}
            {change.tail}
          </>
        )}
      </span>
    </div>
  )
}

/** Compares two texts line by line in a split view: the lines they share, and the lines only one of them has. */
export function TextComparePage() {
  const tr = useT()
  const uid = useId()
  const [before, setBefore] = useState('')
  const [after, setAfter] = useState('')
  const lines = useMemo(() => diffLines(before, after), [before, after])
  const summary = useMemo(() => summarizeDiff(lines), [lines])
  const rows = useMemo(() => diffRows(lines), [lines])
  const compared = before !== '' || after !== ''

  return (
    <>
      <div className="intro">
        <h1>{tr('Compare texts')}</h1>
        <p className="muted">{tr('Paste two texts to see which lines were added, removed or kept.')}</p>
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor={`${uid}-before`} className="field-label">{tr('Original')}</label>
          <textarea id={`${uid}-before`} className="input mono" rows={10} spellCheck={false} value={before} onChange={(e) => setBefore(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor={`${uid}-after`} className="field-label">{tr('Changed')}</label>
          <textarea id={`${uid}-after`} className="input mono" rows={10} spellCheck={false} value={after} onChange={(e) => setAfter(e.target.value)} />
        </div>
      </div>

      {compared && (
        <div className="card stack">
          <p className="subtle num">
            {summary.added === 0 && summary.removed === 0
              ? tr('The texts are identical.')
              : tr('{added} added · {removed} removed · {same} kept', summary)}
          </p>
          <div className="diff" role="table" aria-label={tr('Differences')}>
            <div className="diff-row diff-head" role="row">
              <div className="diff-side" role="columnheader"><span className="diff-no" /><span className="diff-text">{tr('Original')}</span></div>
              <div className="diff-side" role="columnheader"><span className="diff-no" /><span className="diff-text">{tr('Changed')}</span></div>
            </div>
            {rows.map((row, index) => {
              const [left, right] = cellsOf(row)
              return (
                <div key={index} className="diff-row" role="row">
                  <Side cell={left} />
                  <Side cell={right} />
                </div>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}
