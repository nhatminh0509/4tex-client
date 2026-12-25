import { useId, useMemo } from 'react'
import type { AbiParameter } from 'viem'
import { placeholderFor } from '../explorer/abi-args'
import { decodeValues, encodeValues, messageOf, parseTypeList, typeOf } from '../lib/abi-encode'
import type { ToolQuery } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { useToolInput } from '../lib/tool-input'
import { ArgumentCalls } from './argument-calls'
import { optionOf, Segmented, ToolIntro } from './tool-kit'
import { NestedDecodeProvider } from './tx-view/nested-context'
import { ValueRow } from './ui'

type Tab = 'encode' | 'decode'

const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'encode', label: 'Encode' },
  { id: 'decode', label: 'Decode' },
]

// `values` holds one line per parameter, so the whole form fits in the URL.
const DEFAULTS = { tab: 'encode', types: '', values: '', data: '' }

/** The types typed, read as parameters, or why they cannot be. */
function useTypes(text: string): { params?: readonly AbiParameter[]; error?: string } {
  return useMemo(() => {
    try {
      return { params: parseTypeList(text) }
    } catch (e) {
      return { error: messageOf(e) }
    }
  }, [text])
}

const labelOf = (param: AbiParameter, i: number) => `${param.name || `#${i + 1}`} · ${typeOf(param)}`

/** ABI-encodes values by a list of types (abi.encode and abi.encodePacked), and decodes ABI data by a list of types. */
export function AbiEncodePage({ chainId, query }: { chainId: number; query?: ToolQuery }) {
  const tr = useT()
  const uid = useId()
  const { fields, set, setFields } = useToolInput('abi-encode', query, DEFAULTS)
  const tab = optionOf(TABS, fields.tab)
  const types = useTypes(fields.types)
  const params = types.params ?? []
  const texts = fields.values.split('\n')

  const encoded = useMemo(() => {
    if (tab !== 'encode' || params.length === 0) return undefined
    try {
      return encodeValues(params, fields.values.split('\n'))
    } catch (e) {
      return { error: messageOf(e) }
    }
  }, [tab, params, fields.values])

  const decoded = useMemo(() => {
    if (tab !== 'decode' || params.length === 0 || !fields.data.trim()) return undefined
    try {
      return { values: decodeValues(params, fields.data) }
    } catch (e) {
      return { error: messageOf(e) }
    }
  }, [tab, params, fields.data])

  const valuesOf = (next: readonly string[]) => next.map((text) => text.replace(/\n/g, ' ')).join('\n').replace(/\n+$/, '')
  const setValue = (i: number, value: string) => set('values', valuesOf(params.map((_, j) => (j === i ? value : texts[j] ?? ''))))
  // The parameters named as their fields are labelled, so an inner call names the field that carries it.
  const named = useMemo(() => (types.params ?? []).map((p, i) => ({ ...p, name: p.name || `#${i + 1}` })), [types.params])
  // The encode tab holds one line per value, so a string with line breaks cannot be edited there unchanged.
  const editable = decoded?.values?.every((v) => !v.includes('\n')) ? decoded.values : undefined

  return (
    <NestedDecodeProvider chainId={chainId}>
      <ToolIntro title="ABI encoder">{tr('Encode values by their Solidity types the way abi.encode and abi.encodePacked do, or decode ABI data by its types.')}</ToolIntro>
      <Segmented label="Mode" options={TABS} value={tab} onChange={(id) => set('tab', id)} />

      <section className="card card-raised stack" aria-label={tr('Types')}>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-types`}>{tr('Types')}</label>
          <input
            id={`${uid}-types`} className="input mono" spellCheck={false} autoComplete="off" value={fields.types}
            placeholder="uint256 amount, address to, (address,uint24) key" aria-invalid={Boolean(types.error)}
            onChange={(e) => set('types', e.target.value)}
          />
          {types.error && <span className="field-error" role="alert">{types.error}</span>}
        </div>

        {tab === 'encode' && params.map((param, i) => (
          <div className="field" key={`${i}-${typeOf(param)}`}>
            <label className="field-label" htmlFor={`${uid}-v${i}`}>{labelOf(param, i)}</label>
            <input
              id={`${uid}-v${i}`} className="input mono" spellCheck={false} autoComplete="off" value={texts[i] ?? ''}
              placeholder={placeholderFor(param)} onChange={(e) => setValue(i, e.target.value)}
            />
          </div>
        ))}
        {tab === 'encode' && <ArgumentCalls inputs={named} texts={texts} onChange={(next) => set('values', valuesOf(next))} />}

        {tab === 'decode' && (
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-data`}>{tr('ABI data')}</label>
            <textarea
              id={`${uid}-data`} className="input mono" rows={4} spellCheck={false} value={fields.data} placeholder="0x…"
              onChange={(e) => set('data', e.target.value)}
            />
          </div>
        )}
      </section>

      {encoded && (
        <section className="card card-raised stack" aria-label={tr('Result')}>
          {'error' in encoded ? <span className="field-error" role="alert">{encoded.error}</span> : (
            <>
              <ValueRow label="abi.encode" value={encoded.encoded} />
              {encoded.packed ? <ValueRow label="abi.encodePacked" value={encoded.packed} />
                : <span className="subtle">abi.encodePacked: {encoded.packedError}</span>}
            </>
          )}
        </section>
      )}

      {decoded && (
        <section className="card card-raised stack" aria-label={tr('Result')}>
          {'error' in decoded ? <span className="field-error" role="alert">{decoded.error}</span> : (
            <>
              {decoded.values.map((value, i) => <ValueRow key={i} label={labelOf(params[i], i)} value={value} />)}
              <ArgumentCalls inputs={named} texts={decoded.values} />
              {editable && (
                <div className="cluster" style={{ justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => setFields((prev) => ({ ...prev, tab: 'encode', values: valuesOf(editable) }))}>{tr('Edit values')}</button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </NestedDecodeProvider>
  )
}
