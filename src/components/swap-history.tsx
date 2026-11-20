import { useEffect, useState } from 'react'
import { getV4Chain } from '../v4/chains'
import { clearSwapHistory, loadSwapHistory, type SwapHistoryEntry } from '../lib/swap-history'
import { useT } from '../lib/i18n'
import { Icon, shortHex } from './ui'
import { txHref } from '../lib/hash-route'

/** Swaps this browser sent on one chain. `version` changes after each mined swap so the list re-reads storage. */
export function SwapHistory({ chainId, version }: { chainId: number; version: number }) {
  const tr = useT()
  const [entries, setEntries] = useState<SwapHistoryEntry[]>(() => loadSwapHistory(chainId))
  useEffect(() => setEntries(loadSwapHistory(chainId)), [chainId, version])
  if (entries.length === 0) return null
  const explorer = getV4Chain(chainId).chain.blockExplorers?.default.url

  return (
    <section className="card" aria-labelledby="history-title">
      <div className="card-head">
        <h2 className="card-title" id="history-title">{tr('Recent swaps')}</h2>
        <span className="cluster">
          <span className="subtle">{getV4Chain(chainId).chain.name}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { clearSwapHistory(chainId); setEntries([]) }}>{tr('Clear history')}</button>
        </span>
      </div>
      <ul className="rows" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {entries.map((e) => (
          <li key={e.hash} className="history-row">
            <span className="stack history-main" style={{ gap: 'var(--space-1)' }}>
              <span>{e.summary}</span>
              <span className="subtle mono history-pool">{e.pool} · {new Date(e.at).toLocaleString()}</span>
            </span>
            <span className="cluster history-actions">
              <span className={`tag ${e.status === 'success' ? '' : 'tag-danger'}`}>{e.status === 'success' ? tr('Success') : tr('Reverted')}</span>
              <a className="mono" href={txHref(e.hash, chainId)} title={tr('View this transaction')}>{shortHex(e.hash, 10, 8)}</a>
              {explorer && <a className="btn btn-ghost btn-sm" href={`${explorer}/tx/${e.hash}`} target="_blank" rel="noreferrer" aria-label={tr('Open in explorer')}><Icon.external /></a>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
