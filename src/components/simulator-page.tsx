import { useId, useMemo, useState } from 'react'
import { createPublicClient, getAddress, http, isAddress, type AbiFunction, type Address, type Hex } from 'viem'
import { useAccount, usePublicClient } from 'wagmi'
import { simulateTransaction, type SimulationOutcome } from '../bridge/simulate'
import { simulatedEvents } from '../explorer/simulate-events'
import { routeHref } from '../lib/hash-route'
import { tenderlySimulationUrl, type SimulationQuery } from '../lib/simulation-query'
import { abiFunctions, callOf, encodeCall, formOf, parseAbiList, parseFormInput, parseSimulationInput, senderOf, signatureOf, prepareSimulation, type CallArgs, type FormFields, type OverrideRow, type ParsedInput, type TokenRow, type SimulationInput } from '../explorer/simulate-input'
import { useT } from '../lib/i18n'
import type { SimulationEvents } from '../explorer/simulate-events'
import { SimulatedEvents } from './tx-view/event-list'
import { V4_BY_ID } from '../v4/chains'
import { listAbis, useAbiStoreVersion } from '../lib/abi-store'
import { mergeAbis } from '../explorer/resolve-abi'
import { CalldataEditor, CalldataInnerCalls, EditsForm, editsAreValid } from './argument-calls'
import { NestedDecodeProvider } from './tx-view/nested-context'
import { CopyButton, Icon, ValueRow } from './ui'

const SOURCE_NAMES: Record<SimulationInput['source'], string> = { cast: 'cast command', tx: 'transaction JSON', viem: 'viem error log', form: 'the form' }

/** A finished run: its result and events, and the simulation as a link opens it (`sim`, when the call could be prepared). */
type Run = { input: SimulationInput; sender?: Address; outcome: SimulationOutcome; events: SimulationEvents; sim?: SimulationQuery }

const EMPTY_FORM: FormFields = { from: '', to: '', value: '', unit: 'ether', gas: '', block: '', data: '', rpc: '', overrides: [], tokens: [] }

/**
 * Runs a pasted cast command, transaction or viem error as an eth_call on the chosen block. The parsed call is filled
 * into a form below the input, so it can be checked or edited before it runs. Nothing is signed or sent: the page
 * shows what the call would return, or why it would revert.
 */
export function SimulatorPage({ chainId }: { chainId: number }) {
  const tr = useT()
  const uid = useId()
  const { address: connected } = useAccount()
  const client = usePublicClient({ chainId })
  const [text, setText] = useState('')
  const [fields, setFields] = useState<FormFields>(EMPTY_FORM)
  const [abiText, setAbiText] = useState('')
  const [run, setRun] = useState<Run>()
  const [running, setRunning] = useState(false)
  const abi = useMemo(() => parseAbiList(abiText), [abiText])
  const functions = useMemo(() => abiFunctions(abi.abis), [abi])
  const extraAbi = useMemo(() => (abi.abis.length ? { abi: mergeAbis(...abi.abis) } : undefined), [abi])
  const pasted: ParsedInput | undefined = useMemo(() => (text.trim() ? parseSimulationInput(text) : undefined), [text])
  const form = useMemo(() => parseFormInput(fields), [fields])
  const sender = form.ok ? senderOf(form.input, connected) : undefined

  // Pasting fills the form with what was parsed. Any change to the input or the form clears the result, which belongs
  // to the call it ran on.
  const onInput = (next: string) => {
    setText(next)
    setRun(undefined)
    const parsedNext = parseSimulationInput(next)
    // The rows of balance and nonce the user set are kept: pasting fills the call, not those.
    if (parsedNext.ok) setFields((prev) => ({ ...formOf(parsedNext.input), overrides: prev.overrides, tokens: prev.tokens, call: callOf(functions, parsedNext.input.data) }))
    else if (!next.trim()) setFields(EMPTY_FORM)
  }
  const onFields = (next: FormFields) => {
    setFields(next)
    setRun(undefined)
  }
  const onAbi = (next: string) => {
    setAbiText(next)
    setRun(undefined)
  }

  const simulate = async () => {
    if (!form.ok || abi.error || !editsAreValid(`${uid}-edits`)) return
    const { input } = form
    // A call that names its RPC runs there; any other call runs on the network selected in the app.
    const runner = input.rpcUrl ? createPublicClient({ transport: http(input.rpcUrl) }) : client
    if (!runner) return
    setRunning(true)
    try {
      // The call runs on a fixed block, so the link to it shows the same result whenever it is opened.
      const block = input.blockNumber ?? await runner.getBlockNumber().catch(() => undefined)
      const call = await prepareSimulation(runner, input, connected)
      if (!call.ok) {
        setRun({ input, sender: senderOf(input, connected), outcome: { status: 'failed', reason: call.error }, events: { status: 'unavailable', reason: call.error } })
        return
      }
      const [outcome, events] = await Promise.all([
        simulateTransaction(runner, call.from, call.tx, block, abi.abis, call.overrides),
        simulatedEvents(runner, chainId, call.from, call.tx, block, call.overrides, abi.abis),
      ])
      const sim: SimulationQuery = { from: call.from, to: input.to, data: input.data, value: input.value, gas: input.gas, block, overrides: call.overrides, rpc: input.rpcUrl }
      setRun({ input, sender: senderOf(input, connected), outcome, events, sim })
    } finally {
      setRunning(false)
    }
  }

  const tenderly = run?.sim && tenderlySimulationUrl(chainId, run.sim)
  return (
    <>
      <div className="intro">
        <h1>{tr('Simulator')}</h1>
        <p className="muted">{tr('Paste a cast command, a transaction JSON or a viem error log. The call is filled in below, ready to check or edit. It runs as an eth_call on the chosen block: nothing is signed or sent.')}</p>
      </div>

      <div className="card stack">
        <label htmlFor={`${uid}-input`} className="field-label">{tr('Input')}</label>
        <textarea
          id={`${uid}-input`}
          className="input mono"
          rows={5}
          spellCheck={false}
          value={text}
          onChange={(e) => onInput(e.target.value)}
          placeholder={'cast call 0x… "transfer(address,uint256)" 0x… 100\n{"to":"0x…","data":"0xa9059cbb…","value":"0x0"}'}
        />
        {pasted && !pasted.ok && <p className="muted" role="alert">{tr(pasted.error)}</p>}
      </div>

      <NestedDecodeProvider chainId={chainId} extra={extraAbi}>
      <CallForm
          pasted={pasted?.ok ? pasted.input : undefined}
          fields={fields}
          onChange={onFields}
          error={form.ok || !(fields.to.trim() || fields.data.trim()) ? undefined : form.error}
          noSender={form.ok && !sender}
          canSimulate={form.ok && !abi.error && !running && (!!client || !!form.input.rpcUrl)}
          abiText={abiText}
          onAbi={onAbi}
          abiError={abi.error}
          functions={functions}
          running={running}
          onSimulate={simulate}
          idPrefix={uid}
          explorer={V4_BY_ID.get(chainId)?.chain.blockExplorers?.default.url}
      />
      </NestedDecodeProvider>
      {run && <Result run={run} />}
      {run?.sim && (
        <div className="cluster">
          <a className="btn btn-soft btn-sm" href={routeHref({ view: 'simulation', chainId, sim: run.sim })} target="_blank" rel="noreferrer">{tr('View as transaction')}</a>
          {tenderly && <a className="btn btn-ghost btn-sm" href={tenderly} target="_blank" rel="noreferrer" title={tr('Opens the same call in Tenderly. State overrides and your RPC are not carried over.')}>{tr('Open in Tenderly')} <Icon.external /></a>}
          <span className="subtle">{tr('Opens the call as a transaction page, with its trace and money flow, on block {block}.', { block: run.sim.block?.toString() ?? tr('latest') })}</span>
        </div>
      )}
      {run && <SimulatedEvents events={run.events} explorer={V4_BY_ID.get(chainId)?.chain.blockExplorers?.default.url} />}
    </>
  )
}

const UNITS = ['wei', 'gwei', 'ether'] as const

function CallForm({ pasted, fields, onChange, error, noSender, canSimulate, running, onSimulate, abiText, onAbi, abiError, functions, idPrefix, explorer }: {
  /** The input the form was filled from, when a paste parsed. Without one the form is filled by hand. */
  pasted?: SimulationInput
  fields: FormFields
  onChange: (next: FormFields) => void
  error?: string
  noSender: boolean
  canSimulate: boolean
  running: boolean
  onSimulate: () => void
  abiText: string
  onAbi: (next: string) => void
  abiError?: string
  functions: AbiFunction[]
  idPrefix: string
  explorer?: string
}) {
  const tr = useT()
  const abiVersion = useAbiStoreVersion()
  const saved = useMemo(() => listAbis(), [abiVersion])
  const set = <K extends keyof FormFields>(key: K) => (value: FormFields[K]) => onChange({ ...fields, [key]: value })
  const rows = fields.overrides ?? []
  const setRows = (next: OverrideRow[]) => onChange({ ...fields, overrides: next })
  const setRow = (index: number, next: OverrideRow) => setRows(rows.map((row, i) => (i === index ? next : row)))
  const tokenRows = fields.tokens ?? []
  const setTokenRows = (next: TokenRow[]) => onChange({ ...fields, tokens: next })
  const setTokenRow = (index: number, next: TokenRow) => setTokenRows(tokenRows.map((row, i) => (i === index ? next : row)))
  // The picked function and its arguments. Each change builds the calldata from them; a calldata typed in picks its function.
  const fn = fields.call ? functions.find((f) => signatureOf(f) === fields.call?.signature) : undefined
  const args = fields.call?.args ?? []
  const argsEncoded = fn && fields.call && args.some((a) => a.trim()) ? encodeCall(fn, args) : undefined
  const pickFunction = (signature: string) => {
    const next = functions.find((f) => signatureOf(f) === signature)
    if (!next) return onChange({ ...fields, call: undefined })
    const call: CallArgs = { signature, args: next.inputs.map(() => '') }
    const encoded = encodeCall(next, call.args)
    onChange({ ...fields, call, data: 'data' in encoded ? encoded.data : fields.data })
  }
  const setArg = (index: number, text: string) => {
    if (!fn) return
    const nextArgs = fn.inputs.map((_, i) => (i === index ? text : args[i] ?? ''))
    const encoded = encodeCall(fn, nextArgs)
    onChange({ ...fields, call: { signature: signatureOf(fn), args: nextArgs }, data: 'data' in encoded ? encoded.data : fields.data })
  }
  const target = isAddress(fields.to.trim(), { strict: false }) ? getAddress(fields.to.trim()) : undefined
  const setData = (data: string) => onChange({ ...fields, data, call: callOf(functions, data) })
  const text = (key: Exclude<keyof FormFields, 'unit' | 'overrides' | 'tokens' | 'call'>, label: string, placeholder: string) => (
    <div className="field">
      <label htmlFor={`${idPrefix}-${key}`} className="field-label">{tr(label)}</label>
      <input id={`${idPrefix}-${key}`} className="input mono" value={fields[key] ?? ''} placeholder={placeholder} spellCheck={false} onChange={(e) => set(key)(e.target.value)} />
    </div>
  )
  return (
    <div className="card stack">
      <h2>{pasted ? tr('Parsed from {source}', { source: tr(SOURCE_NAMES[pasted.source]) }) : tr('Call')}</h2>
      {pasted?.signature && <ValueRow label={tr('Function')} value={pasted.signature} />}
      {pasted?.write && <p className="muted">{tr('cast send is simulated as a call. Nothing is signed or sent.')}</p>}
      {pasted?.trace && <p className="muted">{tr('--trace is not run here: the result and the revert reason are shown, without a call trace.')}</p>}
      <div className="grid-2">
        {text('from', 'From', '0x… sender (optional, else the connected wallet)')}
        {text('to', 'To', '0x… contract or recipient')}
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor={`${idPrefix}-value`} className="field-label">{tr('Value')}</label>
          <div className="cluster">
            <input id={`${idPrefix}-value`} className="input mono" inputMode="decimal" value={fields.value} placeholder="0" spellCheck={false} onChange={(e) => set('value')(e.target.value)} />
            <select aria-label={tr('Value unit')} className="input" value={fields.unit} onChange={(e) => set('unit')(e.target.value as FormFields['unit'])}>
              {UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
            </select>
          </div>
        </div>
        {text('gas', 'Gas limit', 'auto')}
      </div>
      <div className="grid-2">
        {text('block', 'Block', 'latest')}
        {text('rpc', 'RPC', 'https://… (optional, else the network in the app)')}
      </div>
      <fieldset className="stack" style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <legend className="field-label">{tr('State override (optional)')}</legend>
        <p className="muted">{tr('Set for this simulation only, before the call runs. Nothing is sent.')}</p>
        <div className="field">
          <span className="subtle">{tr('Account balance and nonce')}</span>
          {rows.map((row, i) => (
            <div className="cluster" key={i}>
              <select aria-label={tr('What to set')} className="input" value={row.kind} onChange={(e) => setRow(i, { ...row, kind: e.target.value as OverrideRow['kind'] })}>
                <option value="balance">{tr('ETH balance')}</option>
                <option value="nonce">{tr('Nonce')}</option>
              </select>
              <input aria-label={tr('Account')} className="input mono" value={row.address} placeholder="0x… account" spellCheck={false} onChange={(e) => setRow(i, { ...row, address: e.target.value })} />
              <input aria-label={tr('Value')} className="input mono" inputMode="decimal" value={row.value} placeholder={row.kind === 'balance' ? 'ETH, e.g. 10' : '0'} spellCheck={false} onChange={(e) => setRow(i, { ...row, value: e.target.value })} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRows(rows.filter((_, j) => j !== i))}>{tr('Remove')}</button>
            </div>
          ))}
          <div className="cluster">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRows([...rows, { address: '', kind: 'balance', value: '' }])}>{tr('Add balance or nonce')}</button>
          </div>
        </div>
        <div className="field">
          <span className="subtle">{tr('ERC-20 balance')}</span>
          {tokenRows.map((row, i) => (
            <div className="cluster" key={i}>
              <input aria-label={tr('Token')} className="input mono" value={row.token} placeholder="0x… token" spellCheck={false} onChange={(e) => setTokenRow(i, { ...row, token: e.target.value })} />
              <input aria-label={tr('Account')} className="input mono" value={row.account} placeholder="0x… account" spellCheck={false} onChange={(e) => setTokenRow(i, { ...row, account: e.target.value })} />
              <input aria-label={tr('Amount')} className="input mono" inputMode="decimal" value={row.amount} placeholder={tr('tokens, e.g. 1000')} spellCheck={false} onChange={(e) => setTokenRow(i, { ...row, amount: e.target.value })} />
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTokenRows(tokenRows.filter((_, j) => j !== i))}>{tr('Remove')}</button>
            </div>
          ))}
          <div className="cluster">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTokenRows([...tokenRows, { token: '', account: '', amount: '' }])}>{tr('Add token balance')}</button>
          </div>
          <p className="muted">{tr('The balance is found on chain from the token storage. Works for tokens with the standard mapping layout.')}</p>
        </div>
      </fieldset>
      
      <div className="field">
        <label htmlFor={`${idPrefix}-abi`} className="field-label">{tr('ABI (optional)')}</label>
        {saved.length > 0 && (
          <select aria-label={tr('Saved ABI')} className="input" value="" onChange={(e) => {
            const record = saved.find((r) => r.id === e.target.value)
            if (record) onAbi(record.abiText)
          }}>
            <option value="">{tr('Load a saved ABI, or type one below')}</option>
            {saved.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        )}
        <textarea id={`${idPrefix}-abi`} className="input mono" rows={3} spellCheck={false} value={abiText} placeholder={tr('JSON ABI, or signatures one per line. Separate several ABIs with a blank line.')} onChange={(e) => onAbi(e.target.value)} />
        {abiError && <p className="field-error" role="alert">{tr(abiError)}</p>}
      </div>
      {functions.length > 0 && (
        <div className="field">
          <label htmlFor={`${idPrefix}-fn`} className="field-label">{tr('Function')}</label>
          <select id={`${idPrefix}-fn`} className="input" value={fields.call?.signature ?? ''} onChange={(e) => pickFunction(e.target.value)}>
            <option value="">{tr('Choose a function from the ABI')}</option>
            {functions.map((f) => <option key={signatureOf(f)} value={signatureOf(f)}>{signatureOf(f)}</option>)}
          </select>
          {fn?.inputs.map((input, i) => (
            <div className="field" key={i}>
              <label htmlFor={`${idPrefix}-arg-${i}`} className="field-label">{input.name || `#${i + 1}`} · {input.type}</label>
              <input id={`${idPrefix}-arg-${i}`} className="input mono" value={args[i] ?? ''} placeholder={input.type.endsWith(']') ? '[a,b]' : input.type === 'tuple' || input.type.startsWith('(') ? '(a,b)' : input.type} spellCheck={false} onChange={(e) => setArg(i, e.target.value)} />
            </div>
          ))}
          {argsEncoded && 'error' in argsEncoded && <p className="field-error" role="alert">{argsEncoded.error}</p>}
        </div>
      )}
      <div className="field">
        <label htmlFor={`${idPrefix}-data`} className="field-label">{tr('Data (calldata)')}</label>
        <textarea id={`${idPrefix}-data`} className="input mono" rows={3} spellCheck={false} value={fields.data} placeholder="0x…" onChange={(e) => setData(e.target.value)} />
      </div>
      <EditsForm id={`${idPrefix}-edits`} />
      {/* A function picked from the ABI has its arguments above, so only the calls inside them are shown. */}
      {fn
        ? <CalldataInnerCalls fn={fn} data={fields.data} formId={`${idPrefix}-edits`} explorer={explorer} onChange={setData} />
        : <CalldataEditor data={fields.data} target={target} formId={`${idPrefix}-edits`} explorer={explorer} onChange={setData} />}
      {error && <p className="field-error" role="alert">{tr(error)}</p>}
      {noSender && <p className="muted">{tr('No sender: the call runs without a from, so msg.sender is the zero address.')}</p>}
      <div className="cluster">
        <button type="button" className="btn btn-accent" onClick={onSimulate} disabled={!canSimulate}>
          {running ? tr('Simulating…') : tr('Simulate')}
        </button>
      </div>
    </div>
  )
}

function Result({ run }: { run: Run }) {
  const tr = useT()
  const { outcome } = run
  if (outcome.status === 'success') {
    return (
      <div className="card stack">
        <h2>{tr('Success')}</h2>
        <ValueRow label={tr('Return data')} value={outcome.returnData === '0x' ? tr('none') : outcome.returnData} />
        {outcome.gas !== undefined && <ValueRow label={tr('Gas estimate')} value={outcome.gas.toString()} />}
        {outcome.returnData !== '0x' && <CopyButton value={outcome.returnData} label={tr('Copy return data')} />}
      </div>
    )
  }
  if (outcome.status === 'reverted') {
    return (
      <div className="card stack">
        <h2>{tr('Reverted')}</h2>
        <ValueRow label={tr('Reason')} value={outcome.reason} />
        {outcome.data && <ValueRow label={tr('Revert data')} value={outcome.data as Hex} />}
      </div>
    )
  }
  return (
    <div className="card stack">
      <h2>{tr('Failed')}</h2>
      <ValueRow label={tr('Reason')} value={outcome.reason} />
    </div>
  )
}
