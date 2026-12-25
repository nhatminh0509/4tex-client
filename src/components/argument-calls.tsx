import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { AbiFunction, AbiParameter, Hex } from 'viem'
import { parseArgs, placeholderFor } from '../explorer/abi-args'
import { argumentCalls, editableCall, encodeTexts, replaceArgumentCall, type ArgumentCall } from '../explorer/argument-calls'
import type { Decoded } from '../explorer/decode'
import { useT } from '../lib/i18n'
import { useNestedCall } from './tx-view/nested-context'
import { SourceBadge, Value } from './tx-view/value-view'
import { CopyButton } from './ui'

// The calls inside a function form's arguments, decoded and editable. Editing a value encodes its call again and
// writes it into the argument that carries it, level by level up to the form's own field.

/** The problem with the text typed for one argument, or an empty string. */
function problemWith(input: AbiParameter, text: string): string {
  try {
    parseArgs([input], [text])
    return ''
  } catch (e) {
    return (e as Error).message.split('\n')[0]
  }
}

/**
 * One argument of an inner call. It belongs to the outer form (`formId`) and is marked invalid while its text does not
 * parse: the browser then refuses to submit the form, which would otherwise send the last value that did.
 */
function ArgumentField({ input, text, formId, onChange }: { input: AbiParameter; text: string; formId: string; onChange: (text: string) => void }) {
  const id = useId()
  const ref = useRef<HTMLInputElement>(null)
  const problem = useMemo(() => problemWith(input, text), [input, text])
  useEffect(() => ref.current?.setCustomValidity(problem), [problem])
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{input.name} <span className="mono">({input.type})</span></label>
      <input
        ref={ref} id={id} form={formId} className="input mono" value={text} placeholder={placeholderFor(input)}
        onChange={(e) => onChange(e.target.value)} aria-invalid={Boolean(problem)} autoComplete="off" spellCheck={false}
      />
      {problem && <span className="field-error">{problem}</span>}
    </div>
  )
}

function CallEditor({ decoded, fn, initialTexts, data, formId, explorer, onChange }: {
  decoded: Decoded; fn: AbiFunction; initialTexts: string[]; data: Hex; formId: string; explorer?: string; onChange: (data: Hex) => void
}) {
  const tr = useT()
  // The texts as typed, and the calldata they stand for: calldata changed from outside replaces them.
  const [state, setState] = useState({ data, texts: initialTexts })
  if (state.data !== data) setState({ data, texts: initialTexts })
  const edit = (texts: string[]) => {
    let next: Hex
    try {
      next = encodeTexts(fn, texts)
    } catch {
      setState({ data, texts })
      return
    }
    setState({ data: next, texts })
    if (next !== data) onChange(next)
  }
  return (
    <div className="nested-call">
      <div className="cluster">
        <strong className="mono break">{decoded.signature}</strong>
        <SourceBadge source={decoded.source} name={decoded.abiName} />
        <CopyButton value={data} label={tr('Copy bytes')} />
      </div>
      {fn.inputs.length === 0 && <span className="subtle">{tr('No arguments')}</span>}
      {fn.inputs.map((input, i) => (
        <ArgumentField key={i} input={input} text={state.texts[i]} formId={formId} onChange={(text) => edit(state.texts.map((t, j) => (j === i ? text : t)))} />
      ))}
      <ArgumentCalls inputs={fn.inputs} texts={state.texts} formId={formId} explorer={explorer} onChange={edit} nested />
    </div>
  )
}

function InnerCall({ call, formId, explorer, onChange }: { call: ArgumentCall; formId: string; explorer?: string; onChange: (data: Hex) => void }) {
  const { decoded } = useNestedCall(call.data, call.target)
  const editable = useMemo(() => decoded && editableCall(decoded, call.data), [decoded, call.data])
  return (
    <div className="stack" style={{ gap: 'var(--space-1)' }}>
      <span className="field-label mono">{call.label}</span>
      {decoded && editable
        ? <CallEditor key={decoded.signature} decoded={decoded} fn={editable.fn} initialTexts={editable.texts} data={call.data} formId={formId} explorer={explorer} onChange={onChange} />
        // Not decoded (yet), or not safe to edit: shown as everywhere else in the app.
        : <Value value={call.data} type="bytes" explorer={explorer} hint={call.target} />}
    </div>
  )
}

/** The calls carried by the arguments as typed, decoded with editable values; nothing when there are none. */
export function ArgumentCalls({ inputs, texts, formId, explorer, onChange, nested = false }: {
  inputs: readonly AbiParameter[]
  texts: string[]
  /** The form these values belong to; this must be rendered outside of it, so its buttons do not submit it. */
  formId: string
  explorer?: string
  onChange: (texts: string[]) => void
  /** Inside another inner call, where the explanation was already given. */
  nested?: boolean
}) {
  const tr = useT()
  const calls = useMemo(() => argumentCalls(inputs, texts), [inputs, texts])
  if (calls.length === 0) return null
  return (
    <div className="stack" role="group" aria-label={tr('Calls inside the arguments')}>
      {!nested && <span className="subtle">{tr('Calls inside the arguments: editing a value updates the field that carries it.')}</span>}
      {calls.map((call) => (
        <InnerCall key={call.label} call={call} formId={formId} explorer={explorer} onChange={(data) => onChange(replaceArgumentCall(inputs, texts, call, data))} />
      ))}
    </div>
  )
}
