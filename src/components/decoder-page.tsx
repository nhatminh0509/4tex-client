import { useEffect, useId, useMemo, useState } from 'react'
import type { Abi, Address, Hex } from 'viem'
import { useAbiStoreVersion, listAbis } from '../lib/abi-store'
import { decodeManual, parseAbiInput, parseManualInput, selectorKeyOf, type ManualInputFields } from '../explorer/manual-decode'
import type { Decoded } from '../explorer/decode'
import { ParamTable, SourceBadge } from './tx-view/value-view'
import { NestedDecodeProvider } from './tx-view/nested-context'
import type { ResolvedAbi } from '../explorer/resolve-abi'
import { CopyButton, shortHex } from './ui'

type Mode = ManualInputFields['mode']
type Outcome = { status: 'idle' } | { status: 'loading' } | { status: 'decoded'; decoded: Decoded } | { status: 'unknown'; key: Hex }

const AUTO = 'auto'
/** The decoder has no transaction, so no contract ABIs of its own; nested calls use the chosen ABI, the library and the explorers. */
const NO_CONTRACTS: Record<Address, ResolvedAbi> = {}

/**
 * Decodes a transaction's input (calldata) or an event log (topics and data), like a block explorer's decoder.
 * The ABI is the one picked from the library or pasted here (JSON or readable signatures); without one, the
 * saved ABIs, the common ABIs and the public signature databases are tried.
 */
export function DecoderPage({ chainId }: { chainId: number }) {
  const uid = useId()
  const version = useAbiStoreVersion()
  const saved = useMemo(() => listAbis().filter((r) => r.abi), [version])

  const [mode, setMode] = useState<Mode>('calldata')
  const [data, setData] = useState('')
  const [topics, setTopics] = useState('')
  const [eventData, setEventData] = useState('')
  const [picked, setPicked] = useState(AUTO)
  const [abiText, setAbiText] = useState('')

  const fields: ManualInputFields = { mode, data, topics, eventData }
  const typed = Boolean(data.trim() || topics.trim() || eventData.trim())
  const parsed = useMemo(() => parseManualInput(fields), [mode, data, topics, eventData]) // eslint-disable-line react-hooks/exhaustive-deps
  const pasted = useMemo(() => parseAbiInput(abiText), [abiText])
  const pickedRecord = saved.find((r) => r.id === picked)
  const abi: Abi | undefined = pasted.abi ?? pickedRecord?.abi
  const abiName = pasted.abi ? undefined : pickedRecord?.name
  const extra = useMemo(() => (abi ? { abi, name: abiName } : undefined), [abi, abiName])

  const [outcome, setOutcome] = useState<Outcome>({ status: 'idle' })
  useEffect(() => {
    if (!parsed.input || pasted.error) { setOutcome({ status: 'idle' }); return }
    const input = parsed.input
    const controller = new AbortController()
    setOutcome({ status: 'loading' })
    const key = selectorKeyOf(input)
    decodeManual(input, { abi, abiName, chainId, signal: controller.signal })
      .then((decoded) => {
        if (controller.signal.aborted) return
        setOutcome(decoded ? { status: 'decoded', decoded } : { status: 'unknown', key })
      })
      .catch(() => {
        if (!controller.signal.aborted) setOutcome({ status: 'unknown', key })
      })
    return () => controller.abort()
  }, [parsed.input, abi, abiName, chainId, pasted.error]) // eslint-disable-line react-hooks/exhaustive-deps

  const inputError = typed ? parsed.error : undefined

  return (
    <NestedDecodeProvider chainId={chainId} contracts={NO_CONTRACTS} extra={extra} manual>
      <div className="intro">
        <h1>Decode calldata or an event</h1>
        <p className="muted">Paste a transaction's input, an event's topics and data, or the revert data of a failed call. The ABI is optional: without one, saved ABIs, common ABIs and public signature databases are tried.</p>
      </div>

      <section className="card card-raised stack" aria-label="Data to decode">
        <div className="segmented segmented-sm" role="group" aria-label="What to decode" style={{ alignSelf: 'flex-start' }}>
          <button type="button" aria-pressed={mode === 'calldata'} onClick={() => setMode('calldata')}>Transaction input</button>
          <button type="button" aria-pressed={mode === 'event'} onClick={() => setMode('event')}>Event log</button>
          <button type="button" aria-pressed={mode === 'error'} onClick={() => setMode('error')}>Revert data</button>
        </div>

        {mode !== 'event' ? (
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-data`}>{mode === 'error' ? 'Revert data (the error selector and its arguments)' : 'Input (calldata)'}</label>
            <textarea
              id={`${uid}-data`} className="input mono" rows={4} spellCheck={false} autoComplete="off" value={data}
              placeholder={mode === 'error' ? '0x08c379a0…' : '0xa9059cbb000000000000000000000000…'} onChange={(e) => setData(e.target.value)}
              aria-invalid={Boolean(inputError)}
            />
          </div>
        ) : (
          <>
            <div className="field">
              <label className="field-label" htmlFor={`${uid}-topics`}>Topics (topic0 first, one per line or separated by commas)</label>
              <textarea
                id={`${uid}-topics`} className="input mono" rows={4} spellCheck={false} autoComplete="off" value={topics}
                placeholder="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef" onChange={(e) => setTopics(e.target.value)}
                aria-invalid={Boolean(inputError)}
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor={`${uid}-event-data`}>Data (non-indexed values)</label>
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
            <option value={AUTO}>Automatic: saved, common and public signatures</option>
            {saved.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-abi-text`}>Or paste an ABI (JSON) or signatures, one per line</label>
          <textarea
            id={`${uid}-abi-text`} className="input mono" rows={3} spellCheck={false} value={abiText}
            placeholder={'transfer(address,uint256)\nevent Transfer(address indexed from, address indexed to, uint256 value)'}
            onChange={(e) => setAbiText(e.target.value)} aria-invalid={Boolean(pasted.error)}
          />
          {pasted.error ? <span className="field-error">{pasted.error}</span> : abiText.trim() && <span className="subtle">The pasted ABI is used instead of the selection above.</span>}
        </div>
      </section>

      <Result mode={mode} input={parsed.input} inputError={inputError} outcome={outcome} />
    </NestedDecodeProvider>
  )
}

function Result({ mode, input, inputError, outcome }: {
  mode: Mode
  input?: ReturnType<typeof parseManualInput>['input']
  inputError?: string
  outcome: Outcome
}) {
  if (inputError) return <div className="card muted" role="alert"><span className="field-error">{inputError}</span></div>
  if (!input) return null
  if (outcome.status === 'loading' || outcome.status === 'idle') {
    return <div className="card card-raised muted cluster" role="status"><span className="spinner" aria-hidden /> Decoding</div>
  }
  if (outcome.status === 'unknown') {
    const what = mode === 'event' ? 'topic0' : 'selector'
    return (
      <div className="card card-raised stack">
        <span className="muted">No ABI or public signature matches this {what} <span className="mono">{shortHex(outcome.key, 10, 4)}</span>. Paste its ABI or a signature above.</span>
      </div>
    )
  }

  const { decoded } = outcome
  return (
    <section className="card card-raised stack" aria-label="Decoded result">
      <div className="card-head">
        <div className="cluster" style={{ minWidth: 0 }}>
          <span className="card-title mono break">{decoded.name}</span>
          <SourceBadge source={decoded.source} name={decoded.abiName} />
          <span className="tag mono" title={mode === 'event' ? 'Event topic0' : mode === 'error' ? 'Error selector' : 'Function selector'}>{decoded.selector.slice(0, 10)}</span>
        </div>
        <CopyButton value={decoded.signature} label="Copy the signature" />
      </div>
      <span className="subtle mono break">{decoded.signature}</span>
      <ParamTable params={decoded.params} />
      {decoded.source === 'guessed' && <span className="subtle">The name comes from a public signature database and may be wrong.</span>}
    </section>
  )
}
