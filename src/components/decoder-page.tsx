import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { getAddress, isAddress, type Abi, type Address, type Hex } from 'viem'
import { usePublicClient } from 'wagmi'
import { useAbiStoreVersion, listAbis } from '../lib/abi-store'
import { decodeManual, parseAbiInput, parseManualInput, selectorKeyOf, type ManualInput, type ManualInputFields } from '../explorer/manual-decode'
import { decodeTx, type Decoded } from '../explorer/decode'
import type { RouterCommand } from '../router/decode-commands'
import { ParamTable, SourceBadge } from './tx-view/value-view'
import { RouterCommands } from './tx-view/tx-view'
import { NestedDecodeProvider } from './tx-view/nested-context'
import { editableCall } from '../explorer/argument-calls'
import type { ResolvedAbi } from '../explorer/resolve-abi'
import { DecodedEditor } from './argument-calls'
import { CopyButton, shortHex } from './ui'
import { navigate, routeHref, type DecodeQuery } from '../lib/hash-route'
import { useT } from '../lib/i18n'

type Mode = ManualInputFields['mode']
type Outcome =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'decoded'; decoded: Decoded; commands?: RouterCommand[]; contracts?: Record<Address, ResolvedAbi> }
  | { status: 'unknown'; key: Hex }

const AUTO = 'auto'
/** How long the input must stay unchanged before it is decoded. */
const AUTO_DECODE_DELAY_MS = 400
/** The decoder has no transaction, so no contract ABIs of its own; nested calls use the chosen ABI, the library and the explorers. */
const NO_CONTRACTS: Record<Address, ResolvedAbi> = {}

/**
 * Decodes a transaction's input (calldata) or an event log (topics and data), like a block explorer's decoder.
 * The ABI is the one picked from the library or pasted here (JSON or readable signatures); without one, the
 * saved ABIs, the common ABIs and the public signature databases are tried.
 */
export function DecoderPage({ chainId, query }: { chainId: number; query?: DecodeQuery }) {
  const tr = useT()
  const uid = useId()
  const version = useAbiStoreVersion()
  const saved = useMemo(() => listAbis().filter((r) => r.abi), [version])

  const [mode, setMode] = useState<Mode>(query?.mode === 'event' ? 'event' : 'calldata')
  const [data, setData] = useState(query?.data ?? '')
  const [topics, setTopics] = useState(query?.topics ?? '')
  const [eventData, setEventData] = useState(query?.eventData ?? '')
  const [picked, setPicked] = useState(AUTO)
  const [abiText, setAbiText] = useState('')
  const [contractText, setContractText] = useState('')
  const client = usePublicClient({ chainId })

  // The input is kept in the URL so a decode can be reopened or shared. Typing writes the URL; a route with other input
  // (a link opened while this page is showing) is read in. The last href either side handled stops the two from looping.
  const inputQuery = useMemo<DecodeQuery>(() => ({ mode: mode === 'event' ? 'event' : undefined, data, topics, eventData }), [mode, data, topics, eventData])
  const inputHref = routeHref({ view: 'decode', query: inputQuery })
  const syncedHref = useRef(inputHref)
  useEffect(() => {
    if (inputHref === syncedHref.current) return
    syncedHref.current = inputHref
    navigate({ view: 'decode', query: inputQuery }, { replace: true })
  }, [inputHref, inputQuery])
  useEffect(() => {
    const href = routeHref({ view: 'decode', query })
    if (href === syncedHref.current) return
    syncedHref.current = href
    setMode(query?.mode === 'event' ? 'event' : 'calldata')
    setData(query?.data ?? '')
    setTopics(query?.topics ?? '')
    setEventData(query?.eventData ?? '')
  }, [query])

  const fields: ManualInputFields = { mode, data, topics, eventData }
  const contractTrim = contractText.trim()
  const contractAddr = isAddress(contractTrim) ? getAddress(contractTrim) : undefined
  const contractError = contractTrim && !contractAddr ? tr('The contract address is not a valid address.') : undefined
  const typed = Boolean(data.trim() || topics.trim() || eventData.trim())
  const parsed = useMemo(() => parseManualInput(fields), [mode, data, topics, eventData]) // eslint-disable-line react-hooks/exhaustive-deps
  const pasted = useMemo(() => parseAbiInput(abiText), [abiText])
  const pickedRecord = saved.find((r) => r.id === picked)
  const abi: Abi | undefined = pasted.abi ?? pickedRecord?.abi
  const abiName = pasted.abi ? undefined : pickedRecord?.name
  const extra = useMemo(() => (abi ? { abi, name: abiName } : undefined), [abi, abiName])

  // Decoding runs after the input or ABI has stopped changing for a moment, or at once when Decode is pressed.
  const [request, setRequest] = useState<{ input: ManualInput; abi?: Abi; abiName?: string; contract?: Address }>()
  const [outcome, setOutcome] = useState<Outcome>({ status: 'idle' })
  useEffect(() => {
    if (!request) return
    const { input, abi: requestAbi, abiName: requestAbiName, contract } = request
    const controller = new AbortController()
    setOutcome({ status: 'loading' })
    const key = selectorKeyOf(input)
    // A contract given with no ABI chosen decodes the call the way a transaction to it is decoded: its built-in or saved ABI, and a Universal Router's commands.
    if (contract && input.kind === 'calldata' && !requestAbi && client) {
      decodeTx({ client, signal: controller.signal }, { chainId, to: contract, input: input.data, logs: [] })
        .then((tx) => {
          if (controller.signal.aborted) return
          setOutcome(tx.call ? { status: 'decoded', decoded: tx.call, commands: tx.routerCommands, contracts: tx.contracts } : { status: 'unknown', key })
        })
        .catch(() => {
          if (!controller.signal.aborted) setOutcome({ status: 'unknown', key })
        })
      return () => controller.abort()
    }
    decodeManual(input, { abi: requestAbi, abiName: requestAbiName, chainId, signal: controller.signal })
      .then((decoded) => {
        if (controller.signal.aborted) return
        setOutcome(decoded ? { status: 'decoded', decoded } : { status: 'unknown', key })
      })
      .catch(() => {
        if (!controller.signal.aborted) setOutcome({ status: 'unknown', key })
      })
    return () => controller.abort()
  }, [request, chainId, client])

  // Editing the decoded values writes the calldata above. It ends when the input or the ABI is changed in any other way.
  const [editing, setEditing] = useState<{ decoded: Decoded; data: Hex; abi?: Abi }>()
  const calldata = parsed.input?.kind === 'calldata' ? parsed.input.data : undefined
  const edited = editing && editing.data === calldata && editing.abi === abi ? editing : undefined
  const editable = useMemo(
    () => (calldata && outcome.status === 'decoded' && editableCall(outcome.decoded, calldata) ? outcome.decoded : undefined),
    [calldata, outcome],
  )

  const canDecode = Boolean(parsed.input) && !pasted.error && !contractError
  const decode = () => {
    if (!parsed.input || pasted.error || contractError) return
    setRequest({ input: parsed.input, abi, abiName, contract: contractAddr })
  }

  // Decodes as the user types: waits for a short pause so a partly typed input is not looked up on every keystroke.
  useEffect(() => {
    if (!parsed.input || pasted.error || contractError) return
    const input = parsed.input
    const timer = setTimeout(() => setRequest({ input, abi, abiName, contract: contractAddr }), AUTO_DECODE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [parsed.input, pasted.error, contractError, abi, abiName, contractAddr])

  const inputError = typed ? parsed.error : undefined
  const resolved = outcome.status === 'decoded' && outcome.contracts ? outcome.contracts : NO_CONTRACTS

  return (
    <NestedDecodeProvider chainId={chainId} contracts={resolved} extra={extra} manual>
      <div className="intro">
        <h1>{tr('Decode calldata or an event')}</h1>
        <p className="muted">{tr("Paste a transaction's input, the revert data of a failed call, or an event's topics and data. The ABI is optional: without one, saved ABIs, common ABIs and public signature databases are tried.")}</p>
      </div>

      <section className="card card-raised stack" aria-label={tr('Data to decode')}>
        <div className="segmented segmented-sm" role="group" aria-label={tr('What to decode')} style={{ alignSelf: 'flex-start' }}>
          <button type="button" aria-pressed={mode === 'calldata'} onClick={() => setMode('calldata')}>{tr('Input or revert data')}</button>
          <button type="button" aria-pressed={mode === 'event'} onClick={() => setMode('event')}>{tr('Event log')}</button>
        </div>

        {mode !== 'event' ? (
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-data`}>{tr('Input (calldata) or revert data')}</label>
            <textarea
              id={`${uid}-data`} className="input mono" rows={4} spellCheck={false} autoComplete="off" value={data}
              placeholder="0xa9059cbb000000000000000000000000…" onChange={(e) => setData(e.target.value)}
              aria-invalid={Boolean(inputError)}
            />
          </div>
        ) : (
          <>
            <div className="field">
              <label className="field-label" htmlFor={`${uid}-topics`}>{tr('Topics (topic0 first, one per line or separated by commas)')}</label>
              <textarea
                id={`${uid}-topics`} className="input mono" rows={4} spellCheck={false} autoComplete="off" value={topics}
                placeholder="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" onChange={(e) => setTopics(e.target.value)}
                aria-invalid={Boolean(inputError)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor={`${uid}-event-data`}>{tr('Data (non-indexed values)')}</label>
              <textarea
                id={`${uid}-event-data`} className="input mono" rows={3} spellCheck={false} autoComplete="off" value={eventData}
                placeholder="0x0000000000000000000000000000000000000000000000000000000000000001" onChange={(e) => setEventData(e.target.value)}
              />
            </div>
          </>
        )}

        <div className="field">
          <label className="field-label" htmlFor={`${uid}-abi`}>ABI</label>
          <select id={`${uid}-abi`} className="input" value={picked} onChange={(e) => setPicked(e.target.value)} disabled={Boolean(abiText.trim())}>
            <option value={AUTO}>{tr('Automatic: saved, common and public signatures')}</option>
            {saved.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-abi-text`}>{tr('Or paste an ABI (JSON) or signatures, one per line')}</label>
          <textarea
            id={`${uid}-abi-text`} className="input mono" rows={3} spellCheck={false} value={abiText}
            placeholder={'transfer(address,uint256)\nevent Transfer(address indexed from, address indexed to, uint256 value)'}
            onChange={(e) => setAbiText(e.target.value)} aria-invalid={Boolean(pasted.error)}
          />
          {pasted.error ? <span className="field-error">{pasted.error}</span> : abiText.trim() && <span className="subtle">{tr('The pasted ABI is used instead of the selection above.')}</span>}
        </div>
        <details className="advanced">
          <summary>{tr('Advanced')}</summary>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-contract`}>{tr('Contract address (optional)')}</label>
            <input
              id={`${uid}-contract`} className="input mono" spellCheck={false} autoComplete="off" value={contractText}
              placeholder="0x…" onChange={(e) => setContractText(e.target.value)} aria-invalid={Boolean(contractError)}
            />
            {contractError
              ? <span className="field-error">{contractError}</span>
              : <span className="subtle">{tr("The contract the data was sent to. Its built-in or saved ABI decodes the call, and a Universal Router's commands are shown. Used when no ABI is chosen above.")}</span>}
          </div>
        </details>
        <div className="cluster" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-accent" onClick={decode} disabled={!canDecode}>{tr('Decode')}</button>
        </div>
      </section>

      {edited ? (
        <section className="card card-raised stack" aria-label={tr('Edit values')}>
          <div className="card-head">
            <span className="card-title">{tr('Edit values')}</span>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => setEditing(undefined)}>{tr('Done')}</button>
          </div>
          <span className="subtle">{tr('Editing a value encodes the call again and updates the input above.')}</span>
          <DecodedEditor decoded={edited.decoded} data={edited.data} onChange={(next) => { setData(next); setEditing({ ...edited, data: next }) }} />
        </section>
      ) : (
        <Result
          mode={mode} input={parsed.input} inputError={inputError} outcome={outcome}
          onEdit={editable && calldata && editable.params.length > 0 ? () => setEditing({ decoded: editable, data: calldata, abi }) : undefined}
        />
      )}
    </NestedDecodeProvider>
  )
}

function Result({ mode, input, inputError, outcome, onEdit }: {
  mode: Mode
  input?: ReturnType<typeof parseManualInput>['input']
  inputError?: string
  outcome: Outcome
  /** Opens the decoded values for editing; none when they cannot be encoded back to the same input. */
  onEdit?: () => void
}) {
  const tr = useT()
  if (inputError) return <div className="card muted" role="alert"><span className="field-error">{inputError}</span></div>
  if (!input || outcome.status === 'idle') return null
  if (outcome.status === 'loading') {
    return <div className="card card-raised muted cluster" role="status"><span className="spinner" aria-hidden /> {tr('Decoding')}</div>
  }
  if (outcome.status === 'unknown') {
    const what = mode === 'event' ? 'topic0' : 'selector'
    return (
      <div className="card card-raised stack">
        <span className="muted">{tr('No ABI or public signature matches this {what}', { what })} <span className="mono">{shortHex(outcome.key, 10, 4)}</span>. {tr('Paste its ABI or a signature above.')}</span>
      </div>
    )
  }

  const { decoded } = outcome
  return (
    <section className="card card-raised stack" aria-label={tr('Decoded result')}>
      <div className="card-head">
        <div className="cluster" style={{ minWidth: 0 }}>
          <span className="card-title mono break">{decoded.name}</span>
          <SourceBadge source={decoded.source} name={decoded.abiName} />
          <span className="tag mono" title={mode === 'event' ? tr('Event topic0') : tr('Function or error selector')}>{decoded.selector.slice(0, 10)}</span>
        </div>
        <span className="cluster">
          {onEdit && <button type="button" className="btn btn-soft btn-sm" onClick={onEdit}>{tr('Edit values')}</button>}
          <CopyButton value={decoded.signature} label={tr('Copy the signature')} />
        </span>
      </div>
      <span className="subtle mono break">{decoded.signature}</span>
      {outcome.commands ? <RouterCommands commands={outcome.commands} /> : <ParamTable params={decoded.params} />}
      {decoded.source === 'guessed' && <span className="subtle">{tr('The name comes from a public signature database and may be wrong.')}</span>}
    </section>
  )
}
