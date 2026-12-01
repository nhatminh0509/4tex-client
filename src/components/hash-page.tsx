import { useId, useMemo } from 'react'
import { hashesOf, hashInputBytes, signatureOf, type HashInputKind } from '../lib/hash-tool'
import type { ToolQuery } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { useToolInput } from '../lib/tool-input'
import { optionOf, Segmented, ToolIntro } from './tool-kit'
import { ValueRow } from './ui'

const KINDS: readonly { id: HashInputKind; label: string }[] = [
  { id: 'text', label: 'Text (UTF-8)' },
  { id: 'hex', label: 'Hex' },
]

const DEFAULTS = { input: '', as: 'text' }

/** Hashes text or hex with keccak256, sha256 and ripemd160, and gives the selector and topic of a signature. */
export function HashPage({ query }: { chainId: number; query?: ToolQuery }) {
  const tr = useT()
  const uid = useId()
  const { fields, set } = useToolInput('hash', query, DEFAULTS)
  const kind = optionOf(KINDS, fields.as)
  const read = useMemo(() => hashInputBytes(fields.input, kind), [fields.input, kind])
  const hashes = useMemo(() => (read.bytes && fields.input !== '' ? hashesOf(read.bytes) : undefined), [read.bytes, fields.input])
  const signature = useMemo(() => (kind === 'text' ? signatureOf(fields.input) : undefined), [fields.input, kind])

  return (
    <>
      <ToolIntro title="Hash">{tr('Hash text or hex bytes, and get the 4-byte selector and the event topic of a function or event signature.')}</ToolIntro>

      <section className="card card-raised stack" aria-label={tr('Input')}>
        <Segmented label="Read input as" options={KINDS} value={kind} onChange={(id) => set('as', id)} />
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-input`}>{kind === 'hex' ? tr('Hex bytes') : tr('Text or signature')}</label>
          <textarea
            id={`${uid}-input`} className="input mono" rows={3} spellCheck={false} value={fields.input}
            placeholder={kind === 'hex' ? '0x…' : 'transfer(address,uint256)'} aria-invalid={Boolean(read.error)}
            onChange={(e) => set('input', e.target.value)}
          />
          {read.error && <span className="field-error" role="alert">{tr(read.error)}</span>}
        </div>
      </section>

      {signature && (
        <section className="card card-raised stack" aria-label={tr('Signature')}>
          <span className="field-label">{tr('Signature')}</span>
          <ValueRow label={tr('Signature')} value={signature.signature} />
          <ValueRow label={tr('Selector')} value={signature.selector} />
          <ValueRow label={tr('Event topic')} value={signature.topic} />
        </section>
      )}

      {hashes && (
        <section className="card card-raised stack" aria-label={tr('Hashes')}>
          <span className="field-label">{tr('Hashes')}</span>
          <ValueRow label="keccak256" value={hashes.keccak256} />
          <ValueRow label="sha256" value={hashes.sha256} />
          <ValueRow label="ripemd160" value={hashes.ripemd160} />
        </section>
      )}
    </>
  )
}
