import { useState } from 'react'
import { formatUnits, isHex, type Address } from 'viem'
import type { LogEntry } from '../../explorer/decode'
import type { SimulationEvents } from '../../explorer/simulate-events'
import type { DecodedParam } from '../../explorer/params'
import type { TokenMeta, TokenTransfer } from '../../explorer/transfers'
import { useT } from '../../lib/i18n'
import { UsdValue, ValueRow, groupDigits } from '../ui'
import { TokenLabel, metaOf, nullName } from './transfers-view'
import { AddressText, NamedAddress, SourceBadge, Value } from './value-view'
import { AddAbiButton } from './abi-input'

/** ERC-20 transfers as explorer-style lines: From … To … For amount SYMBOL. */
export function TokenTransfers({ chainId, transfers, tokens, explorer }: {
  chainId: number
  transfers: TokenTransfer[]
  tokens: Record<Address, TokenMeta>
  explorer?: string
}) {
  const tr = useT()
  return (
    <ul className="xfer-list">
      {transfers.map((t) => {
        const meta = metaOf(tokens, t.token)
        return (
          <li key={t.logIndex} className="xfer">
            <span className="xfer-part xfer-from"><span className="xfer-label">{tr('From')}</span><AddressText address={t.from} explorer={explorer} short name={nullName(t.from)} /></span>
            <span className="xfer-part xfer-to"><span className="xfer-label">{tr('To')}</span><AddressText address={t.to} explorer={explorer} short name={nullName(t.to)} /></span>
            <span className="xfer-part xfer-for">
              <span className="xfer-label">{tr('For')}</span>
              <span className="num">{meta.decimals !== undefined ? groupDigits(formatUnits(t.value, meta.decimals)) : tr('{value} (raw)', { value: t.value.toString() })}</span>
              {meta.decimals !== undefined && <UsdValue chainId={chainId} token={t.token} amount={formatUnits(t.value, meta.decimals)} paren />}
              <TokenLabel chainId={chainId} token={t.token} meta={meta} explorer={explorer} />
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
  const tr = useT()
  const [hex, setHex] = useState(false)
  const d = log.decoded
  const indexed = d?.params.filter((p) => p.indexed) ?? []
  const data = d?.params.filter((p) => !p.indexed) ?? []
  const hasNumbers = data.some((p) => typeof p.value === 'bigint')
  return (
    <li className="log">
      <span className="log-index num" aria-label={tr('Log {index}', { index: log.logIndex })}>{log.logIndex}</span>
      <div className="log-body">
        <div className="log-row">
          <span className="log-key">{tr('Address')}</span>
          <NamedAddress address={log.address} explorer={explorer} />
        </div>
        <div className="log-row">
          <span className="log-key">{tr('Name')}</span>
          <span className="cluster">
            {d ? <span className="mono break">{eventHeading(d.name, d.params)}</span> : <span className="muted">{tr('Unknown event')}</span>}
            <SourceBadge source={d?.source} name={d?.abiName} />
            <AddAbiButton address={log.address} decodedBy={d?.source} />
          </span>
        </div>
        <div className="log-row">
          <span className="log-key">{tr('Topics')}</span>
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
          <span className="log-key">{tr('Data')}</span>
          <div className="log-data">
            {d ? (
              data.length === 0 ? <span className="subtle">{tr('No data')}</span> : (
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
                    <div className="segmented segmented-sm" role="group" aria-label={tr('Number format')}>
                      <button aria-pressed={!hex} onClick={() => setHex(false)}>{tr('Dec')}</button>
                      <button aria-pressed={hex} onClick={() => setHex(true)}>{tr('Hex')}</button>
                    </div>
                  )}
                </>
              )
            ) : <span className="mono break">{isHex(log.data) && log.data !== '0x' ? log.data : tr('No data')}</span>}
          </div>
        </div>
      </div>
    </li>
  )
}

/** The event list of a transaction (its receipt logs), or of a simulated call when `description` says so. */
export function LogsTab({ logs, explorer, description = 'Transaction receipt event logs' }: { logs: LogEntry[]; explorer?: string; description?: string }) {
  const tr = useT()
  return (
    <section className="card">
      <p className="muted" style={{ margin: '0 0 var(--space-3)' }}>{tr(description)}</p>
      {logs.length === 0 ? <p className="muted" style={{ margin: 0 }}>{tr('No events.')}</p> : (
        <ul className="log-list">
          {logs.map((l) => <LogEntryView key={l.logIndex} log={l} explorer={explorer} />)}
        </ul>
      )}
    </section>
  )
}

/** The events of a simulated call, listed as the explorer lists a transaction's logs. */
export function SimulatedEvents({ events, explorer }: { events: SimulationEvents; explorer?: string }) {
  const tr = useT()
  if (events.status === 'unavailable') {
    return (
      <div className="card stack">
        <h2>{tr('Events')}</h2>
        <p className="muted">{tr('The events are not shown: this network does not return them for a simulated call.')}</p>
        <ValueRow label={tr('Reason')} value={events.reason} />
      </div>
    )
  }
  return <LogsTab logs={events.events} explorer={explorer} description="Events the simulated call emits" />
}
