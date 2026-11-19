import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { binaryOf, evaluate, hexOf } from '../lib/calculator'
import { useT } from '../lib/i18n'
/** Text that copies itself when it is clicked, with the copy shown as a title. */
function CopyText({ value, className, style, children }: { value: string; className?: string; style?: CSSProperties; children: ReactNode }) {
  const tr = useT()
  return (
    <button
      type="button" className={className} title={tr('Click to copy')}
      style={{ display: 'block', width: '100%', background: 'none', border: 0, padding: 0, color: 'inherit', cursor: 'copy', textAlign: 'left', minWidth: 0, ...style }}
      onClick={() => navigator.clipboard?.writeText(value).catch(() => undefined)}
    >{children}</button>
  )
}

/** What a key looks like: digits, operators, functions and constants, the clear and delete keys, and equals. */
type Tone = 'digit' | 'operator' | 'function' | 'utility' | 'equals'

/**
 * A key of the keypad. Most keys insert `text` at the caret; the rest act on the expression: `clear`, `backspace`,
 * and `equals`, which replaces the expression with its result.
 */
type Key = { label: string; tone: Tone; text?: string; action?: 'clear' | 'backspace' | 'equals' }

const TONE_CLASS: Record<Tone, string> = {
  digit: 'btn-outline',
  operator: 'btn-soft',
  function: 'btn-ghost',
  utility: 'btn-ghost',
  equals: 'btn-accent',
}

/** The keys of a calculator: the digits and operators first, then the functions and constants below them. Five columns. */
const BASIC: Key[] = [
  { label: 'C', tone: 'utility', action: 'clear' },
  { label: '⌫', tone: 'utility', action: 'backspace' },
  { label: '(', tone: 'operator', text: '(' },
  { label: ')', tone: 'operator', text: ')' },
  { label: '÷', tone: 'operator', text: '/' },
  { label: '7', tone: 'digit', text: '7' },
  { label: '8', tone: 'digit', text: '8' },
  { label: '9', tone: 'digit', text: '9' },
  { label: '×', tone: 'operator', text: '*' },
  { label: '%', tone: 'operator', text: '%' },
  { label: '4', tone: 'digit', text: '4' },
  { label: '5', tone: 'digit', text: '5' },
  { label: '6', tone: 'digit', text: '6' },
  { label: '−', tone: 'operator', text: '-' },
  { label: '^', tone: 'operator', text: '^' },
  { label: '1', tone: 'digit', text: '1' },
  { label: '2', tone: 'digit', text: '2' },
  { label: '3', tone: 'digit', text: '3' },
  { label: '+', tone: 'operator', text: '+' },
  { label: '√', tone: 'operator', text: '√' },
  { label: '0', tone: 'digit', text: '0' },
  { label: '.', tone: 'digit', text: '.' },
  { label: '!', tone: 'operator', text: '!' },
  { label: 'mod', tone: 'operator', text: ' mod ' },
  { label: '=', tone: 'equals', action: 'equals' },
]

const FUNCTIONS: Key[] = [
  { label: 'sin', tone: 'function', text: 'sin(' },
  { label: 'cos', tone: 'function', text: 'cos(' },
  { label: 'tan', tone: 'function', text: 'tan(' },
  { label: 'ln', tone: 'function', text: 'ln(' },
  { label: 'log', tone: 'function', text: 'log(' },
  { label: 'π', tone: 'function', text: 'π' },
  { label: 'e', tone: 'function', text: 'e' },
  { label: 'wei', tone: 'function', text: ' wei' },
  { label: 'gwei', tone: 'function', text: ' gwei' },
  { label: 'ether', tone: 'function', text: ' ether' },
]

/** The ether units that the Advanced panel adds to the ones on the keypad: the rest of the denominations. */
const ADVANCED_UNITS: Key[] = ['kwei', 'mwei', 'szabo', 'finney', 'kether', 'mether', 'gether', 'tether'].map((unit) => ({
  label: unit, tone: 'function', text: ` ${unit}`,
}))

const GRID: CSSProperties ={ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 'var(--space-2)' }

/** The calculator is one narrow column, so its input, result and both keypads share the same width. */
const COLUMN: CSSProperties = { maxWidth: 420, width: '100%', margin: '0 auto' }

/** A calculator like a search box: type or tap an expression and its result shows as you go, with exact decimals. */
export function CalculatorPage() {
  const tr = useT()
  const uid = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const caret = useRef<number | undefined>(undefined)
  const [expression, setExpression] = useState('')
  const outcome = useMemo(() => (expression.trim() ? evaluate(expression) : undefined), [expression])
  const result = outcome && 'value' in outcome ? outcome.value : undefined
  const hex = result !== undefined ? hexOf(result) : undefined
  const binary = result !== undefined ? binaryOf(result) : undefined
  const [showBinary, setShowBinary] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)

  // The selection in the input, or the end of the expression when the input is not mounted.
  const selection = (): [number, number] => {
    const input = inputRef.current
    const start = input?.selectionStart ?? expression.length
    return [start, input?.selectionEnd ?? start]
  }
  // Replaces the text between `start` and `end`, and puts the caret after the new text.
  const edit = (start: number, end: number, text: string) => {
    caret.current = start + text.length
    setExpression(expression.slice(0, start) + text + expression.slice(end))
  }
  useLayoutEffect(() => {
    if (caret.current === undefined || !inputRef.current) return
    inputRef.current.setSelectionRange(caret.current, caret.current)
    caret.current = undefined
  }, [expression])

  const press = (key: Key) => {
    if (key.text !== undefined) {
      const [start, end] = selection()
      edit(start, end, key.text)
    } else if (key.action === 'clear') {
      setExpression('')
    } else if (key.action === 'backspace') {
      const [start, end] = selection()
      if (start !== end) edit(start, end, '')
      else if (start > 0) edit(start - 1, start, '')
    } else if (key.action === 'equals' && result !== undefined) {
      caret.current = undefined
      setExpression(result)
    }
  }

  const renderKey = (key: Key) => (
    <button
      key={key.label} type="button" aria-label={key.action ? tr(key.action) : tr('Insert {label}', { label: key.label })}
      className={`btn ${TONE_CLASS[key.tone]}`}
      style={{ height: 48, padding: 0, fontSize: key.tone === 'function' ? 'var(--text-sm)' : 'var(--text-lg)' }}
      disabled={key.action === 'equals' && result === undefined}
      // Keeps the input focused and its caret where it was, so the key acts at the caret.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => press(key)}
    >{key.label}</button>
  )

  return (
    <>
      <div className="intro">
        <h1>{tr('Calculator')}</h1>
        <p className="muted">{tr('Type an expression or tap the keys. The result is exact, with no rounding to floating point.')}</p>
      </div>

      <section className="card card-raised stack" aria-label={tr('Calculator')} style={COLUMN}>
        <div className="cluster" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <label className="field-label" htmlFor={`${uid}-expression`}>{tr('Expression')}</label>
          <button type="button" className={`btn btn-sm ${advancedOpen ? 'btn-soft' : 'btn-ghost'}`} aria-expanded={advancedOpen} onClick={() => setAdvancedOpen(!advancedOpen)}>{tr('Advanced')}</button>
        </div>
        <div className="field">
          <input
            id={`${uid}-expression`} ref={inputRef} className="input mono" spellCheck={false} autoComplete="off" value={expression} style={{ fontSize: 'var(--text-lg)', height: 52 }}
            placeholder="(1 + 2) * 3 ^ 2" onChange={(e) => setExpression(e.target.value)}
            aria-invalid={outcome !== undefined && 'error' in outcome}
          />
        </div>
        {result !== undefined && (
          <div className="stack" style={{ gap: 'var(--space-1)', minWidth: 0 }}>
            <CopyText value={result} className="mono break" style={{ fontSize: 'var(--text-lg)' }}>= {result}</CopyText>
            {hex && <CopyText value={hex} className="subtle mono break">{hex}</CopyText>}
            {showBinary && binary && <CopyText value={binary} className="subtle mono break">{binary}</CopyText>}
          </div>
        )}
        {outcome && 'error' in outcome && <span className="field-error">{outcome.error}</span>}

        <div role="group" aria-label={tr('Keypad')} style={GRID}>{BASIC.map(renderKey)}</div>
        <div role="group" aria-label={tr('Functions and constants')} style={GRID}>{FUNCTIONS.map(renderKey)}</div>
        {advancedOpen && (
          <>
            <label className="cluster subtle">
              <input type="checkbox" checked={showBinary} onChange={(e) => setShowBinary(e.target.checked)} />
              {tr('Show binary')}
            </label>
            <div role="group" aria-label={tr('More ether units')} style={GRID}>{ADVANCED_UNITS.map(renderKey)}</div>
          </>
        )}
      </section>
    </>
  )
}
