import { useEffect, useState, type FormEvent } from 'react'
import { getAddress, isAddress, type Address, type Hex } from 'viem'
import { parseTxHash } from '../explorer/load-tx'
import { clearHistory, loadHistory, saveHistory, withEntry, type SearchEntry } from '../explorer/search-history'
import { navigate } from '../lib/hash-route'
import { getV4Chain } from '../v4/chains'
import { useT } from '../lib/i18n'

/** What the explorer's search box points to: a transaction by its hash, or an address. */
export type ExplorerTarget = { view: 'tx'; hash: Hex } | { view: 'address'; address: Address }

export function parseExplorerQuery(text: string): ExplorerTarget | undefined {
  const value = text.trim()
  const hash = parseTxHash(value)
  if (hash) return { view: 'tx', hash }
  if (isAddress(value, { strict: false })) return { view: 'address', address: getAddress(value) }
  return undefined
}

/**
 * The explorer's one search box: a transaction hash opens the transaction, an address opens the address. Focusing
 * the box lists the searches made on this chain before, and each one can be picked again.
 */
export function ExplorerSearch({ chainId, initial }: { chainId: number; initial?: string }) {
  const tr = useT()
  const [text, setText] = useState(initial ?? '')
  const [touched, setTouched] = useState(false)
  const [open, setOpen] = useState(false)
  const [history, setHistory] = useState<SearchEntry[]>(loadHistory)
  useEffect(() => { setText(initial ?? ''); setTouched(false) }, [initial])
  const target = parseExplorerQuery(text)
  const chain = getV4Chain(chainId).chain
  const recent = history.filter((e) => e.chainId === chainId)

  // Records the search, then opens it. The search is saved as typed, and moves to the top when it is searched again.
  const go = (query: string) => {
    const value = query.trim()
    const next = withEntry(history, { query: value, chainId })
    setHistory(next)
    saveHistory(next)
    setText(value)
    setOpen(false)
    const found = parseExplorerQuery(value)
    if (found) navigate({ ...found, chainId })
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (target) go(text)
  }

  const clear = () => {
    clearHistory()
    setHistory([])
  }

  return (
    <div className="explorer-search">
      <form className="tx-search-bar" onSubmit={submit} role="search">
        <label className="sr-only" htmlFor="explorer-search">{tr('Address or transaction hash on {chain}', { chain: chain.name })}</label>
        <input
          id="explorer-search" className="input mono" spellCheck={false} autoComplete="off"
          placeholder={tr('Search by address or transaction hash on {chain}', { chain: chain.name })}
          value={text} onChange={(e) => setText(e.target.value)} aria-invalid={touched && !target}
          onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
          onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}
          aria-expanded={open && recent.length > 0} aria-controls="explorer-search-recent"
        />
        <button className="btn btn-accent" type="submit">{tr('View')}</button>
      </form>
      {open && recent.length > 0 && (
        <div className="explorer-search-recent" id="explorer-search-recent">
          <div className="explorer-search-recent-head">
            <span className="subtle">{tr('Recent')}</span>
            {/* Pressed on mousedown so the input does not lose focus before the click. */}
            <button type="button" className="btn btn-ghost btn-sm" onMouseDown={(e) => e.preventDefault()} onClick={clear}>{tr('Clear')}</button>
          </div>
          {recent.map((e) => (
            <button
              type="button" key={e.query} className="explorer-search-recent-item mono"
              onMouseDown={(ev) => ev.preventDefault()} onClick={() => go(e.query)}
            >
              {e.query}
            </button>
          ))}
        </div>
      )}
      {touched && !target && (
        <span className="field-error">{tr('Enter an address (0x and 40 hex characters) or a transaction hash (0x and 64 hex characters).')}</span>
      )}
    </div>
  )
}
