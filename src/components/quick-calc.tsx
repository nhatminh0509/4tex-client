import { useEffect, useId, useState, type CSSProperties } from 'react'
import { evaluate } from '../lib/calculator'
import { useChainScope } from '../lib/chain-scope'
import { useT } from '../lib/i18n'
import { ALL_TOOLS } from '../tools'

/** The bar sits near the top of the window, like a spotlight, so its height changing never moves the input. */
const BACKDROP: CSSProperties = { placeItems: 'start center', paddingTop: '14vh' }
const PANEL: CSSProperties = { width: 'min(640px, 100%)', gap: 'var(--space-2)', boxShadow: 'var(--shadow-overlay)' }
/** The results area keeps a fixed height, so the list appearing or changing does not resize the bar. */
const RESULTS: CSSProperties = { minHeight: 200, display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }

/** The quick bar: Cmd+K (Ctrl+K elsewhere) opens it. Text searches the tools; text starting with `=` is calculated. */
export function QuickCalc() {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return open ? <QuickCalcDialog onClose={() => setOpen(false)} /> : null
}

function QuickCalcDialog({ onClose }: { onClose: () => void }) {
  const tr = useT()
  const uid = useId()
  // The chain the app is on; Base is the app's default when no chain is set.
  const chainId = useChainScope() ?? 8453
  const [text, setText] = useState('')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const calcMode = text.trimStart().startsWith('=')
  const expression = calcMode ? text.trimStart().slice(1) : ''
  const outcome = calcMode && expression.trim() ? evaluate(expression) : undefined
  const result = outcome && 'value' in outcome ? outcome.value : undefined
  const query = calcMode ? '' : text.trim().toLowerCase()
  const matches = query
    ? ALL_TOOLS.filter((t) => tr(t.label).toLowerCase().includes(query) || tr(t.title).toLowerCase().includes(query))
    : []

  // Enter copies a calculation's result, or opens the first tool that matches the search.
  const submit = () => {
    if (calcMode) {
      if (result === undefined) return
      navigator.clipboard?.writeText(result).catch(() => undefined)
      onClose()
    } else if (matches[0]) {
      window.location.hash = matches[0].href(chainId)
      onClose()
    }
  }

  return (
    <div className="backdrop" style={BACKDROP} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={tr('Quick search')} className="card card-raised stack" style={PANEL}>
        <label className="sr-only" htmlFor={`${uid}-input`}>{tr('Search or calculate')}</label>
        <input
          id={`${uid}-input`} className="input mono" autoFocus spellCheck={false} autoComplete="off" value={text}
          style={{ fontSize: 'var(--text-lg)', height: 52 }} placeholder={tr('Search a tool, or type = and a calculation')}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submit() }}
        />

        <div style={RESULTS}>
          {calcMode && result !== undefined && <span className="mono break" style={{ fontSize: 'var(--text-lg)' }}>= {result}</span>}
          {calcMode && outcome && 'error' in outcome && <span className="field-error">{outcome.error}</span>}

          {!calcMode && matches.map((t) => (
            <button
              key={t.view} type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start' }}
              onClick={() => { window.location.hash = t.href(chainId); onClose() }}
            >
              <span>{tr(t.label)}</span>
              <span className="subtle">{tr(t.title)}</span>
            </button>
          ))}
          {!calcMode && query && matches.length === 0 && <span className="muted">{tr('No tool matches.')}</span>}
        </div>

        <span className="subtle">{tr('Enter copies a calculation, or opens the first tool that matches.')}</span>
      </div>
    </div>
  )
}
