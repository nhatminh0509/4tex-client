import { useEffect, useId, useState, type FormEvent } from 'react'
import { useAccount, usePublicClient, useSwitchChain } from 'wagmi'
import { sendTransaction } from 'wagmi/actions'
import { encodeFunctionData, getAddress, isAddress, toHex, type AbiFunction, type Address, type Hex } from 'viem'
import { config } from '../wagmi'
import { parseArgs, parseNativeAmount, placeholderFor } from '../explorer/abi-args'
import { callFunction, functionSelector, functionSignature, type CallOutcome } from '../explorer/contract-call'
import { castCommand } from '../explorer/cast'
import type { SimClient } from '../bridge/simulate'
import { simulatedEvents, type SimulateRequestClient, type SimulationEvents } from '../explorer/simulate-events'
import type { ProxyClient } from '../explorer/proxy'
import { routeHref, txHref } from '../lib/hash-route'
import { lowerAddress } from '../lib/address-case'
import { inputsKey, loadFunctionInputs, saveFunctionInputs } from '../lib/function-inputs'
import { defaultRpcUrls } from '../lib/rpc-config'
import { useT } from '../lib/i18n'
import { getV4Chain } from '../v4/chains'
import { ArgumentCalls } from './argument-calls'
import { ParamTable } from './tx-view/value-view'
import { SimulatedEvents } from './tx-view/event-list'
import { CopyButton, shortHex } from './ui'

// The Read, Write and Simulate tabs of a contract, like an explorer's: one form per function. Reads and
// simulations are eth_calls on the latest state; writes are sent by the connected wallet, which asks the user.

export type FunctionMode = 'read' | 'write' | 'simulate'

/** A function to open with its arguments filled in, from calldata that was parsed; a new nonce each time. */
export type Prefill = { fn: AbiFunction; texts: string[]; nonce: number }

type Result =
  | { kind: 'call'; outcome: CallOutcome; simulated: boolean; events?: SimulationEvents; link?: string }
  | { kind: 'sent'; hash: Hex }
  | { kind: 'error'; message: string }

const messageOf = (e: unknown) => {
  const err = e as { shortMessage?: unknown; message?: unknown }
  const text = typeof err?.shortMessage === 'string' ? err.shortMessage : typeof err?.message === 'string' ? err.message : String(e)
  return text.split('\n')[0]
}

function CallResult({ outcome, simulated, explorer }: { outcome: CallOutcome; simulated: boolean; explorer?: string }) {
  const tr = useT()
  if (outcome.status === 'reverted') return <div className="notice notice-danger mono">{simulated ? tr('Would revert:') : tr('Reverted:')} {outcome.reason}</div>
  if (outcome.status === 'failed') return <div className="notice notice-warning">{outcome.reason}</div>
  return (
    <div className="stack fn-result">
      {simulated && (
        <div className="cluster">
          <span className="tag tag-success">{tr('Would succeed')}</span>
          {outcome.gas !== undefined && <span className="subtle">{tr('Estimated gas {gas}', { gas: outcome.gas.toString() })}</span>}
        </div>
      )}
      {outcome.outputs ? (
        <ParamTable params={outcome.outputs} explorer={explorer} />
      ) : (
        <div className="row-kv">
          <span className="subtle">{tr('Return data')}</span>
          <span className="cluster" style={{ justifyContent: 'flex-end' }}>
            <span className="mono">{outcome.returnData === '0x' ? tr('none') : shortHex(outcome.returnData, 18, 8)}</span>
            {outcome.returnData !== '0x' && <CopyButton value={outcome.returnData} label={tr('Copy the return data')} />}
          </span>
        </div>
      )}
    </div>
  )
}

type FunctionProps = {
  mode: FunctionMode
  chainId: number
  /** The address the functions are called on. */
  address: Address
  explorer?: string
  onConnect: () => void
  /** The sender a simulation starts from; else the connected wallet. */
  defaultFrom?: Address
}

type Collected = { args: unknown[]; amount?: bigint; sender?: Address }

/** One function's form: its arguments, a value when payable, a sender when simulated, and the result. */
function FunctionForm({ fn, mode, chainId, address, explorer, onConnect, defaultFrom, initialTexts, onTextsChange }: FunctionProps & { fn: AbiFunction; initialTexts?: string[]; onTextsChange?: (texts: string[]) => void }) {
  const tr = useT()
  // Overloads share a name, so field ids come from React rather than from the function name.
  const uid = useId()
  const formId = `${uid}-form`
  const client = usePublicClient({ chainId })
  const { address: account, chainId: walletChainId, isConnected } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  // The form comes back with what was last typed for this function of this contract; a prefill from parsed calldata wins.
  const storageKey = inputsKey(chainId, address, functionSignature(fn))
  const [saved] = useState(() => loadFunctionInputs(storageKey, fn.inputs.length))
  const [texts, setTexts] = useState<string[]>(() => initialTexts ?? saved?.texts ?? fn.inputs.map(() => ''))
  const editTexts = (next: string[]) => {
    setTexts(next)
    onTextsChange?.(next)
  }
  const [value, setValue] = useState(() => saved?.value ?? '')
  const [from, setFrom] = useState(() => {
    if (saved?.from) return saved.from
    const start = defaultFrom ?? account
    return start ? lowerAddress(start) : ''
  })
  // `from` is saved only once it differs from the address it starts with, so a wallet's address is not pinned.
  const [startFrom] = useState(from)
  useEffect(() => {
    saveFunctionInputs(storageKey, { texts, value, from: from === startFrom && !saved?.from ? '' : from })
  }, [storageKey, texts, value, from, startFrom, saved])
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [result, setResult] = useState<Result>()
  const payable = fn.stateMutability === 'payable'
  const nativeSymbol = getV4Chain(chainId).chain.nativeCurrency.symbol

  // The arguments as the form holds them, checked; throws with the first problem found.
  const collect = (): Collected => {
    const args = parseArgs(fn.inputs, texts)
    const amount = payable ? parseNativeAmount(value) : undefined
    let sender: Address | undefined
    if (mode === 'simulate' && from.trim()) {
      if (!isAddress(from.trim(), { strict: false })) throw new Error('From: expected a 0x address of 40 hex characters.')
      sender = getAddress(from.trim())
    }
    return { args, amount, sender }
  }

  const copyCast = async () => {
    setResult(undefined)
    // An inner call's value that does not parse is not in the arguments yet; the browser points at it.
    if (!(document.getElementById(formId) as HTMLFormElement | null)?.reportValidity()) return
    let command: string
    try {
      const { args, amount, sender } = collect()
      command = castCommand({ write: mode === 'write', address, fn, args, from: sender, value: amount, rpcUrl: defaultRpcUrls(chainId)[0] })
    } catch (e) {
      setResult({ kind: 'error', message: messageOf(e) })
      return
    }
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
      setTimeout(() => setCopied(false), 1200)
    } catch {
      setResult({ kind: 'error', message: tr('Could not copy to the clipboard.') })
    }
  }

  const run = async () => {
    setResult(undefined)
    let input: Collected
    try {
      input = collect()
    } catch (e) {
      setResult({ kind: 'error', message: messageOf(e) })
      return
    }
    const { args, amount, sender } = input
    setBusy(true)
    try {
      if (mode === 'write') {
        if (!isConnected) {
          onConnect()
          return
        }
        if (walletChainId !== chainId) await switchChainAsync({ chainId })
        const data = encodeFunctionData({ abi: [fn], functionName: fn.name, args } as Parameters<typeof encodeFunctionData>[0])
        const hash = await sendTransaction(config, { to: address, data, value: amount, chainId })
        setResult({ kind: 'sent', hash })
      } else {
        if (!client) throw new Error(tr('No RPC for chain {id}.', { id: chainId }))
        // A simulation runs on a fixed block, so the link to it shows the same result whenever it is opened.
        const simulated = mode === 'simulate'
        const block = simulated ? await client.getBlockNumber().catch(() => undefined) : undefined
        const outcome = await callFunction(client as SimClient, address, fn, args, { from: sender, value: amount, blockNumber: block })
        const data = encodeFunctionData({ abi: [fn], functionName: fn.name, args } as Parameters<typeof encodeFunctionData>[0])
        // A simulation also lists the events its call would emit, as the Simulator does.
        const events = simulated
          ? await simulatedEvents(client as SimClient & SimulateRequestClient & ProxyClient, chainId, sender, {
            to: address,
            data,
            value: amount === undefined ? undefined : toHex(amount),
          }, block)
          : undefined
        const link = simulated ? routeHref({ view: 'simulation', chainId, sim: { from: sender, to: address, data, value: amount, block } }) : undefined
        setResult({ kind: 'call', outcome, simulated, events, link })
      }
    } catch (e) {
      setResult({ kind: 'error', message: messageOf(e) })
    } finally {
      setBusy(false)
    }
  }

  // A read without arguments shows its value at once, as an explorer does.
  const autoRun = mode === 'read' && fn.inputs.length === 0
  useEffect(() => {
    if (autoRun) void run()
  }, [autoRun, chainId, address]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run()
  }
  const button = mode === 'read' ? tr('Query') : mode === 'simulate' ? tr('Simulate') : !isConnected ? tr('Connect a wallet') : walletChainId !== chainId ? tr('Switch network and write') : tr('Write')

  return (
    // Only the fields are inside the form: the buttons of decoded values (copy, expand, decode) would otherwise submit it.
    <div className="stack fn-form">
      <form id={formId} className="stack" onSubmit={submit}>
        {fn.inputs.map((input, i) => (
          <div className="field" key={i}>
            <label className="field-label" htmlFor={`${uid}-${i}`}>{input.name || `arg${i}`} <span className="mono">({input.type})</span></label>
            <input
              id={`${uid}-${i}`}
              className="input mono"
              value={texts[i]}
              placeholder={placeholderFor(input)}
              onChange={(e) => editTexts(texts.map((t, j) => (j === i ? e.target.value : t)))}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        ))}
        {payable && (
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-value`}>{tr('Value ({symbol})', { symbol: nativeSymbol })}</label>
            <input id={`${uid}-value`} className="input mono" value={value} placeholder="0" onChange={(e) => setValue(e.target.value)} autoComplete="off" />
          </div>
        )}
        {mode === 'simulate' && (
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-from`}>{tr('From (any address; empty sends no sender)')}</label>
            <input id={`${uid}-from`} className="input mono" value={from} placeholder="0x…" onChange={(e) => setFrom(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
        )}
      </form>
      <ArgumentCalls inputs={fn.inputs} texts={texts} formId={formId} explorer={explorer} onChange={editTexts} />
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="subtle mono">{functionSelector(fn)}</span>
        <span className="cluster">
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void copyCast()}>{copied ? tr('Copied') : tr('Copy cast')}</button>
          <button className={mode === 'write' ? 'btn btn-accent' : 'btn btn-soft'} type="submit" form={formId} disabled={busy}>
            {busy && <span className="spinner" aria-hidden />} {button}
          </button>
        </span>
      </div>
      {mode === 'write' && <span className="subtle">{tr('Your wallet shows the transaction and asks you to approve it.')}</span>}
      {result?.kind === 'error' && <div className="field-error">{result.message}</div>}
      {result?.kind === 'call' && <CallResult outcome={result.outcome} simulated={result.simulated} explorer={explorer} />}
      {result?.kind === 'call' && result.link && (
        <div className="cluster">
          <a className="btn btn-soft btn-sm" href={result.link} target="_blank" rel="noreferrer">{tr('View as transaction')}</a>
        </div>
      )}
      {result?.kind === 'call' && result.events && <SimulatedEvents events={result.events} explorer={explorer} />}
      {result?.kind === 'sent' && (
        <div className="notice notice-success">
          {tr('Sent.')} <a href={txHref(result.hash, chainId)} className="mono">{shortHex(result.hash, 10, 8)}</a>
        </div>
      )}
    </div>
  )
}

function FunctionItem({ prefill, onPrefillEdit, ...props }: FunctionProps & { fn: AbiFunction; index: number; prefill?: Prefill; onPrefillEdit?: (texts: string[]) => void }) {
  const { fn, index } = props
  // A prefill for this function opens it and fills its arguments; a later prefill with a new nonce does so again.
  const matched = prefill && functionSignature(prefill.fn) === functionSignature(fn) ? prefill : undefined
  const nonce = matched?.nonce
  const [open, setOpen] = useState(matched !== undefined)
  useEffect(() => {
    if (nonce !== undefined) setOpen(true)
  }, [nonce])
  return (
    <details className="fn-item" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary className="fn-head">
        <span className="subtle">{index + 1}.</span> <span className="mono break">{functionSignature(fn)}</span>
        {fn.stateMutability === 'payable' && <span className="tag tag-warning">payable</span>}
      </summary>
      {/* Mounted only while open, so a read without arguments queries when it is opened. */}
      {open && <FunctionForm {...props} key={nonce ?? 'form'} initialTexts={matched?.texts} onTextsChange={matched && onPrefillEdit} />}
    </details>
  )
}

/**
 * A contract's functions for one tab, with a filter when there are many; `prefill` opens one with its arguments filled.
 * `onPrefillEdit` gets that function's arguments as they are edited, to keep them in `prefill` when the tab changes.
 */
export function FunctionList({ fns, prefill, onPrefillEdit, ...props }: FunctionProps & { fns: AbiFunction[]; prefill?: Prefill; onPrefillEdit?: (texts: string[]) => void }) {
  const tr = useT()
  const { mode } = props
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const shown = needle ? fns.filter((f) => functionSignature(f).toLowerCase().includes(needle) || functionSelector(f).includes(needle)) : fns
  if (fns.length === 0) {
    return <p className="subtle" style={{ margin: 0 }}>{mode === 'read' ? tr('This contract has no read functions in its ABI.') : tr('This contract has no write functions in its ABI.')}</p>
  }
  return (
    <div className="stack">
      {fns.length > 8 && (
        <input className="input" type="search" placeholder={tr('Filter by name or selector')} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={tr('Filter functions')} />
      )}
      <div className="fn-list">
        {shown.map((fn) => (
          <FunctionItem key={`${mode}:${functionSignature(fn)}`} fn={fn} index={fns.indexOf(fn)} prefill={prefill} onPrefillEdit={onPrefillEdit} {...props} />
        ))}
        {shown.length === 0 && <p className="subtle" style={{ margin: 0 }}>{tr('No function matches "{query}".', { query: query.trim() })}</p>}
      </div>
    </div>
  )
}
