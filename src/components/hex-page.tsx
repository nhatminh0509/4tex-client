import { useId, useMemo } from 'react'
import type { Hex } from 'viem'
import { messageOf } from '../lib/abi-encode'
import type { ToolQuery } from '../lib/hash-route'
import { HEX_INPUT_KINDS, hexInputBytes, hexViews, padBytes, sliceBytes } from '../lib/hex-bytes'
import { useT } from '../lib/i18n'
import { useToolInput } from '../lib/tool-input'
import { optionOf, Segmented, ToolIntro } from './tool-kit'
import { ValueRow } from './ui'

const PAD_SIDES = [
  { id: 'none', label: 'No padding' },
  { id: 'left', label: 'Pad left' },
  { id: 'right', label: 'Pad right' },
] as const

const DEFAULTS = { input: '', as: 'hex', start: '', length: '', pad: 'none', padTo: '32' }

/** A whole number typed in a field, or undefined when the field is empty or not a number. */
const intOf = (text: string) => (/^-?\d+$/.test(text.trim()) ? Number(text.trim()) : undefined)

/** Converts bytes between hex, a number, UTF-8 text, a byte array and bytes32, with slicing and padding. */
export function HexPage({ query }: { chainId: number; query?: ToolQuery }) {
  const tr = useT()
  const uid = useId()
  const { fields, set } = useToolInput('hex', query, DEFAULTS)
  const kind = optionOf(HEX_INPUT_KINDS, fields.as)
  const pad = optionOf(PAD_SIDES, fields.pad)
  const read = useMemo(() => hexInputBytes(fields.input, kind), [fields.input, kind])

  const result = useMemo((): { hex?: Hex; error?: string } => {
    if (!read.hex || (kind === 'text' && fields.input === '')) return {}
    try {
      const start = intOf(fields.start)
      let hex = start !== undefined || intOf(fields.length) !== undefined ? sliceBytes(read.hex, start ?? 0, intOf(fields.length)) : read.hex
      const padTo = intOf(fields.padTo)
      if (pad !== 'none' && padTo !== undefined && padTo > 0) hex = padBytes(hex, padTo, pad)
      return { hex }
    } catch (e) {
      return { error: messageOf(e) }
    }
  }, [read.hex, kind, fields.input, fields.start, fields.length, fields.padTo, pad])
  const views = result.hex ? hexViews(result.hex) : undefined

  return (
    <>
      <ToolIntro title="Hex / bytes">{tr('Convert bytes between hex, a number, UTF-8 text, a byte array and bytes32, and slice or pad them.')}</ToolIntro>

      <section className="card card-raised stack" aria-label={tr('Input')}>
        <Segmented label="Read input as" options={HEX_INPUT_KINDS} value={kind} onChange={(id) => set('as', id)} />
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-input`}>{tr('Input')}</label>
          <textarea
            id={`${uid}-input`} className="input mono" rows={3} spellCheck={false} value={fields.input} aria-invalid={Boolean(read.error)}
            placeholder={kind === 'hex' ? '0x…' : kind === 'decimal' ? '1000000' : kind === 'bytes' ? '[1, 2, 3]' : 'hello'}
            onChange={(e) => set('input', e.target.value)}
          />
          {read.error && <span className="field-error" role="alert">{tr(read.error)}</span>}
        </div>
        <div className="cluster">
          <div className="field" style={{ flex: '1 1 120px' }}>
            <label className="field-label" htmlFor={`${uid}-start`}>{tr('Slice from byte')}</label>
            <input id={`${uid}-start`} className="input mono" inputMode="numeric" value={fields.start} placeholder="0" onChange={(e) => set('start', e.target.value)} />
          </div>
          <div className="field" style={{ flex: '1 1 120px' }}>
            <label className="field-label" htmlFor={`${uid}-length`}>{tr('Length in bytes')}</label>
            <input id={`${uid}-length`} className="input mono" inputMode="numeric" value={fields.length} placeholder={tr('To the end')} onChange={(e) => set('length', e.target.value)} />
          </div>
        </div>
        <div className="cluster">
          <Segmented label="Padding" options={PAD_SIDES} value={pad} onChange={(id) => set('pad', id)} />
          {pad !== 'none' && (
            <label className="cluster subtle" htmlFor={`${uid}-pad`}>
              {tr('to')}
              <input id={`${uid}-pad`} className="input mono" style={{ width: 72 }} inputMode="numeric" value={fields.padTo} onChange={(e) => set('padTo', e.target.value)} />
              {tr('bytes')}
            </label>
          )}
        </div>
        {result.error && <span className="field-error" role="alert">{result.error}</span>}
      </section>

      {views && (
        <section className="card card-raised stack" aria-label={tr('Result')}>
          <span className="field-label">{tr('{n} bytes', { n: views.size })}</span>
          <ValueRow label="Hex" value={views.hex} />
          <ValueRow label={tr('Number')} value={views.decimal} />
          <ValueRow label={tr('Text (UTF-8)')} value={views.text ?? tr('Not valid UTF-8')} />
          {views.bytes32 && <ValueRow label="bytes32" value={views.bytes32} />}
          <ValueRow label={tr('Byte array')} value={views.bytes} />
        </section>
      )}
    </>
  )
}
