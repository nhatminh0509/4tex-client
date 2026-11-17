import { useEffect, useId, useState, type FormEvent } from 'react'
import { useAccount, usePublicClient, useSwitchChain } from 'wagmi'
import { sendTransaction } from 'wagmi/actions'
import { encodeFunctionData, getAddress, isAddress, type AbiFunction, type Address, type Hex } from 'viem'
import { config } from '../wagmi'
import { parseArgs, parseNativeAmount, placeholderFor } from '../explorer/abi-args'
import { callFunction, functionSelector, functionSignature, type CallOutcome } from '../explorer/contract-call'
import { castCommand } from '../explorer/cast'
import type { SimClient } from '../bridge/simulate'
import { txHref } from '../lib/hash-route'
import { lowerAddress } from '../lib/address-case'
import { defaultRpcUrls } from '../lib/rpc-config'
import { getV4Chain } from '../v4/chains'
import { ParamTable } from './tx-view/value-view'
import { CopyButton, shortHex } from './ui'

// The Read, Write and Simulate tabs of a contract, like an explorer's: one form per function. Reads and
// simulations are eth_calls on the latest state; writes are sent by the connected wallet, which asks the user.

export type FunctionMode = 'read' | 'write' | 'simulate'

/** A function to open with its arguments filled in, from calldata that was parsed; a new nonce each time. */
export type Prefill = { fn: AbiFunction; texts: string[]; nonce: number }

type Result =
  | { kind: 'call'; outcome: CallOutcome; simulated: boolean }
  | { kind: 'sent'; hash: Hex }
  | { kind: 'error'; message: string }

const messageOf = (e: unknown) => {
  const err = e as { shortMessage?: unknown; message?: unknown }
  const text = typeof err?.shortMessage === 'string' ? err.shortMessage : typeof err?.message === 'string' ? err.message : String(e)
  return text.split('\n')[0]
}

function CallResult({ outcome, simulated, explorer }: { outcome: CallOutcome; simulated: boolean; explorer?: string }) {
  if (outcome.status === 'reverted') return <div className="notice notice-danger mono">{simulated ? 'Would revert: ' : 'Reverted: '}{outcome.reason}</div>
  if (outcome.status === 'failed') return <div className="notice notice-warning">{outcome.reason}</div>
  return (
    <div className="stack fn-result">
      {simulated && (
        <div className="cluster">
          <span className="tag tag-success">Would succeed</span>
          {outcome.gas !== undefined && <span className="subtle">Estimated gas {outcome.gas.toString()}</span>}
        </div>
      )}
      {outcome.outputs ? (
        <ParamTable params={outcome.outputs} explorer={explorer} />
      ) : (
        <div className="row-kv">
          <span className="subtle">Return data</span>
          <span className="cluster" style={{ justifyContent: 'flex-end' }}>
            <span className="mono">{outcome.returnData === '0x' ? 'none' : shortHex(outcome.returnData, 18, 8)}</span>
            {outcome.returnData !== '0x' && <CopyButton value={outcome.returnData} label="Copy the return data" />}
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
function FunctionForm({ fn, mode, chainId, address, explorer, onConnect, defaultFrom, initialTexts }: FunctionProps & { fn: AbiFunction; initialTexts?: string[] }) {
  // Overloads share a name, so field ids come from React rather than from the function name.
  const uid = useId()
  const client = usePublicClient({ chainId })
  const { address: account, chainId: walletChainId, isConnected } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const [texts, setTexts] = useState<string[]>(() => initialTexts ?? fn.inputs.map(() => ''))
  const [value, setValue] = useState('')
  const [from, setFrom] = useState(() => {
    const start = defaultFrom ?? account
    return start ? lowerAddress(start) : ''
  })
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
      setResult({ kind: 'error', message: 'Could not copy to the clipboard.' })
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
        if (!client) throw new Error(`No RPC for chain ${chainId}.`)
        const outcome = await callFunction(client as SimClient, address, fn, args, { from: sender, value: amount })
        setResult({ kind: 'call', outcome, simulated: mode === 'simulate' })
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
  const button = mode === 'read' ? 'Query' : mode === 'simulate' ? 'Simulate' : !isConnected ? 'Connect a wallet' : walletChainId !== chainId ? 'Switch network and write' : 'Write'

  return (
    <form className="stack fn-form" onSubmit={submit}>
      {fn.inputs.map((input, i) => (
        <div className="field" key={i}>
          <label className="field-label" htmlFor={`${uid}-${i}`}>{input.name || `arg${i}`} <span className="mono">({input.type})</span></label>
          <input
            id={`${uid}-${i}`}
            className="input mono"
            value={texts[i]}
            placeholder={placeholderFor(input)}
            onChange={(e) => setTexts(texts.map((t, j) => (j === i ? e.target.value : t)))}
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      ))}
      {payable && (
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-value`}>Value ({nativeSymbol})</label>
          <input id={`${uid}-value`} className="input mono" value={value} placeholder="0" onChange={(e) => setValue(e.target.value)} autoComplete="off" />
        </div>
      )}
      {mode === 'simulate' && (
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-from`}>From (any address; empty sends no sender)</label>
          <input id={`${uid}-from`} className="input mono" value={from} placeholder="0x…" onChange={(e) => setFrom(e.target.value)} autoComplete="off" spellCheck={false} />
        </div>
      )}
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="subtle mono">{functionSelector(fn)}</span>
        <span className="cluster">
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void copyCast()}>{copied ? 'Copied' : 'Copy cast'}</button>
          <button className={mode === 'write' ? 'btn btn-accent' : 'btn btn-soft'} type="submit" disabled={busy}>
            {busy && <span className="spinner" aria-hidden />} {button}
          </button>
        </span>
      </div>
      {mode === 'write' && <span className="subtle">Your wallet shows the transaction and asks you to approve it.</span>}
      {result?.kind === 'error' && <div className="field-error">{result.message}</div>}
      {result?.kind === 'call' && <CallResult outcome={result.outcome} simulated={result.simulated} explorer={explorer} />}
      {result?.kind === 'sent' && (
        <div className="notice notice-success">
          Sent. <a href={txHref(result.hash, chainId)} className="mono">{shortHex(result.hash, 10, 8)}</a>
        </div>
      )}
    </form>
  )
}

function FunctionItem({ prefill, ...props }: FunctionProps & { fn: AbiFunction; index: number; prefill?: Prefill }) {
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
      {open && <FunctionForm {...props} key={nonce ?? 'form'} initialTexts={matched?.texts} />}
    </details>
  )
}

/** A contract's functions for one tab, with a filter when there are many; `prefill` opens one with its arguments filled. */
export function FunctionList({ fns, prefill, ...props }: FunctionProps & { fns: AbiFunction[]; prefill?: Prefill }) {
  const { mode } = props
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const shown = needle ? fns.filter((f) => functionSignature(f).toLowerCase().includes(needle) || functionSelector(f).includes(needle)) : fns
  if (fns.length === 0) {
    return <p className="subtle" style={{ margin: 0 }}>{mode === 'read' ? 'This contract has no read functions in its ABI.' : 'This contract has no write functions in its ABI.'}</p>
  }
  return (
    <div className="stack">
      {fns.length > 8 && (
        <input className="input" type="search" placeholder="Filter by name or selector" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter functions" />
      )}
      <div className="fn-list">
        {shown.map((fn) => (
          <FunctionItem key={`${mode}:${functionSignature(fn)}`} fn={fn} index={fns.indexOf(fn)} prefill={prefill} {...props} />
        ))}
        {shown.length === 0 && <p className="subtle" style={{ margin: 0 }}>No function matches "{query.trim()}".</p>}
      </div>
    </div>
  )
}
