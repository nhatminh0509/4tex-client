import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { size, type AbiFunction, type AbiParameter, type Address, type Hex } from 'viem'
import { parseArgs, placeholderFor } from '../explorer/abi-args'
import { argumentCalls, decodedFunction, editableCall, encodeTexts, replaceArgumentCall } from '../explorer/argument-calls'
import { decodeCall, type Decoded } from '../explorer/decode'
import { normalizeHex } from '../explorer/manual-decode'
import { looksLikeCalldata } from '../explorer/nested'
import { ChainScope } from '../lib/chain-scope'
import { useT } from '../lib/i18n'
import { V4_BY_ID } from '../v4/chains'
import { AddAbiProvider } from './tx-view/abi-input'
import { NestedDecodeProvider, useNestedCall } from './tx-view/nested-context'
import { SourceBadge, Value } from './tx-view/value-view'
import { CopyButton } from './ui'

// Calldata decoded with editable values: the calls inside a form's arguments, or a calldata field itself. Editing a
// value encodes its call again and writes it into what carries it, level by level up to the page's own field. These
// must be rendered inside a `NestedDecodeProvider`.

/** The form that inner values belong to on a page whose own fields are in no form; see `editsAreValid`. */
export function EditsForm({ id }: { id: string }) {
  return <form id={id} hidden onSubmit={(e) => e.preventDefault()} />
}

/**
 * Whether every inner value of the form parses; the browser points at the first that does not. To be checked before
 * acting on the arguments, which keep the last value that did.
 */
export const editsAreValid = (formId: string) => (document.getElementById(formId) as HTMLFormElement | null)?.reportValidity() ?? true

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
 * One argument of an inner call. It belongs to the page's form (`formId`), if any, and is marked invalid while its text does not
 * parse: the browser then refuses to submit the form, which would otherwise send the last value that did.
 */
function ArgumentField({ input, text, formId, onChange }: { input: AbiParameter; text: string; formId?: string; onChange: (text: string) => void }) {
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
  decoded: Decoded; fn: AbiFunction; initialTexts: string[]; data: Hex; formId?: string; explorer?: string; onChange: (data: Hex) => void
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
  const applied = fn.inputs.every((input, i) => !problemWith(input, state.texts[i]))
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
      {!applied && <span className="field-error" role="alert">{tr('Not applied: until the value above is fixed, the call keeps its last valid arguments.')}</span>}
    </div>
  )
}

function InnerCall({ label, data, target, formId, explorer, onChange }: {
  label: string; data: Hex; target?: Address; formId?: string; explorer?: string; onChange?: (data: Hex) => void
}) {
  const { decoded } = useNestedCall(data, target)
  const editable = useMemo(() => decoded && editableCall(decoded, data), [decoded, data])
  return (
    <div className="stack" style={{ gap: 'var(--space-1)' }}>
      <span className="field-label mono">{label}</span>
      {decoded && editable && onChange
        ? <CallEditor key={decoded.signature} decoded={decoded} fn={editable.fn} initialTexts={editable.texts} data={data} formId={formId} explorer={explorer} onChange={onChange} />
        // Read-only here, not decoded (yet), or not safe to edit: shown as everywhere else in the app.
        : <Value value={data} type="bytes" explorer={explorer} hint={target} />}
    </div>
  )
}

/** The calls carried by the arguments as typed, decoded; their values are editable with `onChange`. Nothing when there are none. */
export function ArgumentCalls({ inputs, texts, formId, explorer, onChange, nested = false }: {
  inputs: readonly AbiParameter[]
  texts: string[]
  /** The form these values belong to; this must be rendered outside of it, so its buttons do not submit it. */
  formId?: string
  explorer?: string
  onChange?: (texts: string[]) => void
  /** Inside another inner call, where the explanation was already given. */
  nested?: boolean
}) {
  const tr = useT()
  const calls = useMemo(() => argumentCalls(inputs, texts), [inputs, texts])
  if (calls.length === 0) return null
  return (
    <div className="stack" role="group" aria-label={tr('Calls inside the arguments')}>
      {!nested && <span className="subtle">{onChange ? tr('Calls inside the arguments: editing a value updates the field that carries it.') : tr('Calls inside the arguments')}</span>}
      {calls.map((call) => (
        <InnerCall
          key={call.label} label={call.label} data={call.data} target={call.target} formId={formId} explorer={explorer}
          onChange={onChange && ((data) => onChange(replaceArgumentCall(inputs, texts, call, data)))}
        />
      ))}
    </div>
  )
}

type EditorProps = { formId?: string; explorer?: string; onChange: (data: Hex) => void }

/** A calldata field's call, decoded with editable values, with the ABI of `target` when it is known. */
export function CalldataEditor({ data, target, ...props }: EditorProps & { data: string; target?: Address }) {
  const tr = useT()
  const hex = data.trim() ? normalizeHex(data) : undefined
  if (!hex || !looksLikeCalldata(hex)) return null
  return <InnerCall label={tr('Decoded call')} data={hex} target={target} {...props} />
}

/** Calldata, or revert data, already decoded as `decoded`, with editable values; `data` may since have other arguments. */
export function DecodedEditor({ decoded, data, ...props }: EditorProps & { decoded: Decoded; data: Hex }) {
  const fn = useMemo(() => decodedFunction(decoded), [decoded])
  const current = useMemo(() => {
    const call = decodeCall([fn], data, decoded.source)
    return call && editableCall(call, data)
  }, [fn, data, decoded.source])
  return current ? <CallEditor decoded={decoded} fn={current.fn} initialTexts={current.texts} data={data} {...props} /> : null
}

/** Only the calls inside the arguments of `fn`'s calldata, for a page that has fields for the arguments themselves. */
export function CalldataInnerCalls({ fn, data, onChange, ...props }: EditorProps & { fn: AbiFunction; data: string }) {
  const editable = useMemo(() => {
    const hex = data.trim() ? normalizeHex(data) : undefined
    const decoded = hex && size(hex) >= 4 ? decodeCall([fn], hex, 'user') : undefined
    return hex && decoded && editableCall(decoded, hex)
  }, [fn, data])
  return editable ? <ArgumentCalls inputs={editable.fn.inputs} texts={editable.texts} onChange={(texts) => onChange(encodeTexts(editable.fn, texts))} {...props} /> : null
}

type TransactionEdit = {
  /** The form the values belong to; check it with `editsAreValid` before using the calldata. */
  formId: string
  /** Whether the calldata shown is already changed, so there is something to undo. */
  changed: boolean
  /** Called with the calldata as edited, or with undefined to go back to the original one. */
  onChange: (data: Hex | undefined) => void
}

/** Calldata shown decoded, with a button that turns its values into fields when it can be encoded again exactly. */
function EditableCall({ data, target, explorer, edit }: { data: Hex; target?: Address; explorer?: string; edit: TransactionEdit }) {
  const tr = useT()
  const { decoded } = useNestedCall(data, target)
  const canEdit = useMemo(() => Boolean(decoded?.params.length && editableCall(decoded, data)), [decoded, data])
  const [open, setOpen] = useState(false)
  // Undoing starts the fields over, so a text that does not parse goes too: it never reached the calldata.
  const [round, setRound] = useState(0)
  const editing = open && canEdit
  const toggle = () => {
    if (!editing) setOpen(true)
    else if (editsAreValid(edit.formId)) setOpen(false)
  }
  const undo = () => {
    edit.onChange(undefined)
    setRound(round + 1)
  }
  return (
    <>
      <EditsForm id={edit.formId} />
      {(canEdit || edit.changed) && (
        <div className="cluster" style={{ justifyContent: 'flex-end' }}>
          {(editing || edit.changed) && <button type="button" className="btn btn-ghost btn-sm" onClick={undo}>{tr('Undo changes')}</button>}
          {canEdit && <button type="button" className="btn btn-soft btn-sm" onClick={toggle}>{editing ? tr('Done') : tr('Edit values')}</button>}
        </div>
      )}
      {editing
        ? <CalldataEditor key={round} data={data} target={target} formId={edit.formId} explorer={explorer} onChange={edit.onChange} />
        : <Value value={data} type="bytes" explorer={explorer} hint={target} />}
    </>
  )
}

/**
 * The call of a transaction made elsewhere (signed, or asked for by a dapp), decoded with the calls inside it. Its
 * values can be changed with `edit`, for a transaction that is not signed yet.
 * Leave `to` out when `chainId` is not known to be the transaction's own: another contract may have that address.
 */
export function TransactionCall({ chainId, to, data, edit }: { chainId: number; to?: Address; data: Hex; edit?: TransactionEdit }) {
  const explorer = V4_BY_ID.get(chainId)?.chain.blockExplorers?.default.url
  return (
    <ChainScope.Provider value={chainId}>
      <NestedDecodeProvider chainId={chainId}>
        <AddAbiProvider chainId={chainId} hasAbi={() => false}>
          {edit
            ? <EditableCall data={data} target={to} explorer={explorer} edit={edit} />
            : <Value value={data} type="bytes" explorer={explorer} hint={to} />}
        </AddAbiProvider>
      </NestedDecodeProvider>
    </ChainScope.Provider>
  )
}
