import { useEffect, useState } from 'react'
import { getV4Chain } from '../v4/chains'
import { loadSwapHistory, type SwapHistoryEntry } from '../lib/swap-history'
import { Icon, shortHex } from './ui'

/** Swaps this browser sent on one chain. `version` changes after each mined swap so the list re-reads storage. */
export function SwapHistory({ chainId, version }: { chainId: number; version: number }) {
  const [entries, setEntries] = useState<SwapHistoryEntry[]>(() => loadSwapHistory(chainId))
  useEffect(() => setEntries(loadSwapHistory(chainId)), [chainId, version])
  if (entries.length === 0) return null
  const explorer = getV4Chain(chainId).chain.blockExplorers?.default.url

  return (
    <section className="card" aria-labelledby="history-title">
      <div className="card-head">
        <h2 className="card-title" id="history-title">Recent swaps</h2>
        <span className="subtle">{getV4Chain(chainId).chain.name}</span>
      </div>
      <ul className="rows" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {entries.map((e) => (
          <li key={e.hash} className="row-kv" style={{ alignItems: 'flex-start' }}>
            <span className="stack" style={{ gap: 'var(--space-1)' }}>
              <span>{e.summary}</span>
              <span className="subtle mono">{e.pool} · {new Date(e.at).toLocaleString()}</span>
            </span>
            <span className="cluster">
              <span className={`tag ${e.status === 'success' ? '' : 'tag-danger'}`}>{e.status === 'success' ? 'Success' : 'Reverted'}</span>
              {explorer
                ? <a className="mono cluster" href={`${explorer}/tx/${e.hash}`} target="_blank" rel="noreferrer">{shortHex(e.hash, 10, 8)} <Icon.external /></a>
                : <span className="mono">{shortHex(e.hash, 10, 8)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
