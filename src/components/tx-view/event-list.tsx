import { useState } from 'react'
import { formatUnits, isHex, type Address } from 'viem'
import type { LogEntry } from '../../explorer/decode'
import type { DecodedParam } from '../../explorer/params'
import type { TokenMeta, TokenTransfer } from '../../explorer/transfers'
import { TokenAvatar } from '../ui'
import { AddressText, NamedAddress, SourceBadge, Value } from './value-view'
import { AddAbiButton } from './abi-input'

/** ERC-20 transfers as explorer-style lines: From … To … For amount SYMBOL. */
export function TokenTransfers({ chainId, transfers, tokens, explorer }: {
  chainId: number
  transfers: TokenTransfer[]
  tokens: Record<Address, TokenMeta>
  explorer?: string
}) {
  return (
    <ul className="xfer-list">
      {transfers.map((t) => {
        const meta = tokens[t.token] ?? {}
        return (
          <li key={t.logIndex} className="xfer">
            <span className="xfer-part xfer-from"><span className="xfer-label">From</span><AddressText address={t.from} explorer={explorer} short /></span>
            <span className="xfer-part xfer-to"><span className="xfer-label">To</span><AddressText address={t.to} explorer={explorer} short /></span>
            <span className="xfer-part xfer-for">
              <span className="xfer-label">For</span>
              <span className="num">{meta.decimals !== undefined ? formatUnits(t.value, meta.decimals) : `${t.value} (raw)`}</span>
              <span className="cluster" style={{ gap: 4 }}>
                <TokenAvatar chainId={chainId} symbol={meta.symbol ?? '?'} address={t.token} size={16} />
                {meta.symbol ? <span>{meta.symbol}</span> : <AddressText address={t.token} explorer={explorer} short />}
              </span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Event signature with argument names, `index_topic_N` marking indexed arguments (explorer convention). */
function eventHeading(name: string, params: DecodedParam[]) {
  let topic = 0
  return `${name} (${params.map((p) => `${p.indexed ? `index_topic_${++topic} ` : ''}${p.type} ${p.name}`).join(', ')})`
}

function DataValue({ param, explorer, hex }: { param: DecodedParam; explorer?: string; hex: boolean }) {
  if (hex && typeof param.value === 'bigint') {
    const v = param.value
    return <span className="mono break">{`${v < 0n ? '-' : ''}0x${(v < 0n ? -v : v).toString(16)}`}</span>
  }
  return <Value value={param.value} type={param.type} components={param.components} explorer={explorer} />
}

function LogEntryView({ log, explorer }: { log: LogEntry; explorer?: string }) {
  const [hex, setHex] = useState(false)
  const d = log.decoded
  const indexed = d?.params.filter((p) => p.indexed) ?? []
  const data = d?.params.filter((p) => !p.indexed) ?? []
  const hasNumbers = data.some((p) => typeof p.value === 'bigint')
  return (
    <li className="log">
      <span className="log-index num" aria-label={`Log ${log.logIndex}`}>{log.logIndex}</span>
      <div className="log-body">
        <div className="log-row">
          <span className="log-key">Address</span>
          <NamedAddress address={log.address} explorer={explorer} />
        </div>
        <div className="log-row">
          <span className="log-key">Name</span>
          <span className="cluster">
            {d ? <span className="mono break">{eventHeading(d.name, d.params)}</span> : <span className="muted">Unknown event</span>}
            <SourceBadge source={d?.source} name={d?.abiName} />
            <AddAbiButton address={log.address} decodedBy={d?.source} />
          </span>
        </div>
        <div className="log-row">
          <span className="log-key">Topics</span>
          <ol className="topics" start={0}>
            {log.topics.map((t, i) => {
              const p = i > 0 ? indexed[i - 1] : undefined
              return (
                <li key={i}>
                  <span className="topic-n num">{i}</span>
                  {p ? <span className="cluster topic-val"><span className="subtle">{p.name}</span><DataValue param={p} explorer={explorer} hex={false} /></span>
                    : <span className="mono break">{t}</span>}
                </li>
              )
            })}
          </ol>
        </div>
        <div className="log-row">
          <span className="log-key">Data</span>
          <div className="log-data">
            {d ? (
              data.length === 0 ? <span className="subtle">No data</span> : (
                <>
                  <dl className="data-list">
                    {data.map((p, i) => (
                      <div key={i} className="data-item">
                        <dt className="mono">{p.name}</dt>
                        <dd><DataValue param={p} explorer={explorer} hex={hex} /></dd>
                      </div>
                    ))}
                  </dl>
                  {hasNumbers && (
                    <div className="segmented segmented-sm" role="group" aria-label="Number format">
                      <button aria-pressed={!hex} onClick={() => setHex(false)}>Dec</button>
                      <button aria-pressed={hex} onClick={() => setHex(true)}>Hex</button>
                    </div>
                  )}
                </>
              )
            ) : <span className="mono break">{isHex(log.data) && log.data !== '0x' ? log.data : 'No data'}</span>}
          </div>
        </div>
      </div>
    </li>
  )
}

export function LogsTab({ logs, explorer }: { logs: LogEntry[]; explorer?: string }) {
  return (
    <section className="card">
      <p className="muted" style={{ margin: '0 0 var(--space-3)' }}>Transaction receipt event logs</p>
      {logs.length === 0 ? <p className="muted" style={{ margin: 0 }}>No events.</p> : (
        <ul className="log-list">
          {logs.map((l) => <LogEntryView key={l.logIndex} log={l} explorer={explorer} />)}
        </ul>
      )}
    </section>
  )
}
