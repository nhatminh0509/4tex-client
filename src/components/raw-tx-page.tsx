import { useEffect, useId, useState } from 'react'
import { size } from 'viem'
import { messageOf } from '../lib/abi-encode'
import { addressHref, routeHref, txHref, type ToolQuery } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { decodeRawTx, type RawTx } from '../lib/raw-tx'
import { useToolInput } from '../lib/tool-input'
import { V4_BY_ID } from '../v4/chains'
import { TransactionCall } from './argument-calls'
import { ToolIntro } from './tool-kit'
import { ValueRow } from './ui'

const DEFAULTS = { raw: '' }

/** Reads a serialized transaction into its fields, and recovers the hash and sender of a signed one. Nothing is sent. */
export function RawTxPage({ chainId, query }: { chainId: number; query?: ToolQuery }) {
  const tr = useT()
  const uid = useId()
  const { fields, set } = useToolInput('raw-tx', query, DEFAULTS)
  const [result, setResult] = useState<{ tx?: RawTx; error?: string }>({})

  useEffect(() => {
    const raw = fields.raw.trim()
    if (!raw) return setResult({})
    let live = true
    decodeRawTx(raw).then((tx) => live && setResult({ tx }), (e) => live && setResult({ error: messageOf(e) }))
    return () => { live = false }
  }, [fields.raw])

  const { tx, error } = result
  // Explorer links use the transaction's own chain when the app knows it.
  const ownChain = tx?.chainId !== undefined && V4_BY_ID.has(tx.chainId)
  const linkChain = ownChain && tx?.chainId !== undefined ? tx.chainId : chainId

  return (
    <>
      <ToolIntro title="Raw transaction">{tr('Paste a serialized transaction (legacy, EIP-2930, EIP-1559, EIP-4844 or EIP-7702) to read its fields, its hash and who signed it. Nothing is sent.')}</ToolIntro>

      <section className="card card-raised stack" aria-label={tr('Input')}>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-raw`}>{tr('Raw transaction')}</label>
          <textarea
            id={`${uid}-raw`} className="input mono" rows={5} spellCheck={false} value={fields.raw} placeholder="0x02f8…"
            aria-invalid={Boolean(error)} onChange={(e) => set('raw', e.target.value)}
          />
          {error && <span className="field-error" role="alert">{error}</span>}
        </div>
      </section>

      {tx && (
        <section className="card card-raised stack" aria-label={tr('Transaction')}>
          {tx.hash ? <ValueRow label={tr('Transaction hash')} value={tx.hash} /> : <span className="subtle">{tr('Not signed: there is no sender or hash.')}</span>}
          {tx.from && <ValueRow label={tr('From')} value={tx.from} />}
          {tx.fields.map(([label, value]) => <ValueRow key={label} label={tr(label)} value={tr(value)} />)}
          {/* The data of a contract creation is bytecode, not a call. */}
          {tx.to && tx.data && size(tx.data) >= 4 && <TransactionCall key={tx.data} chainId={linkChain} to={ownChain ? tx.to : undefined} data={tx.data} />}
          <div className="cluster">
            {tx.hash && <a className="btn btn-ghost btn-sm" href={txHref(tx.hash, linkChain)}>{tr('Open in Explorer')}</a>}
            {tx.from && <a className="btn btn-ghost btn-sm" href={addressHref(tx.from, linkChain)}>{tr('Open sender')}</a>}
            {tx.data && tx.data !== '0x' && <a className="btn btn-ghost btn-sm" href={routeHref({ view: 'decode', query: { data: tx.data } })}>{tr('Decode calldata')}</a>}
          </div>
        </section>
      )}
    </>
  )
}
