import { useMemo, useState } from 'react'
import { V4_CHAINS, V4_BY_ID } from '../v4/chains'
import {
  defaultRpcUrls, endpointKey, envRpcUrl, getRpcUrls, maskRpcUrl, parseRpcUrl, setRpcUrls, useRpcVersion,
} from '../lib/rpc-config'
import { testRpc, type RpcTest } from '../lib/rpc-test'
import { CopyButton } from './ui'

type Status = RpcTest | 'testing'

function StatusTag({ status }: { status?: Status }) {
  if (!status) return null
  if (status === 'testing') return <span className="subtle cluster"><span className="spinner" aria-hidden /> Testing…</span>
  if (status.ok) return <span className="tag tag-success num">Chain {status.chainId} · block {status.block?.toLocaleString('en-US')} · {status.ms} ms</span>
  if (status.wrongChain) return <span className="tag tag-danger">Wrong network: it serves chain {status.chainId}</span>
  return <span className="tag tag-danger" title={status.error}>{status.error}</span>
}

/** One endpoint: its masked URL (API keys sit in the path or query), a test result, and the actions given. */
function Row({ index, url, label, status, onTest, children }: { index?: number; url: string; label?: string; status?: Status; onTest: () => void; children?: React.ReactNode }) {
  return (
    <li className="tx-item">
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="cluster" style={{ minWidth: 0 }}>
          {index !== undefined && <span className="tag num" aria-label={`Position ${index}`}>{index}</span>}
          <span className="mono break" title="The path and query of the URL are hidden because they often hold an API key">{maskRpcUrl(url)}</span>
          {label && <span className="subtle">{label}</span>}
          <CopyButton value={url} label="Copy the full URL" />
        </span>
        <span className="cluster">
          <StatusTag status={status} />
          <button className="btn btn-sm" onClick={onTest} disabled={status === 'testing'}>Test</button>
          {children}
        </span>
      </div>
    </li>
  )
}

/**
 * The RPC endpoints the whole app uses, per network: an ordered list, tried in turn. Yours come first, then the
 * one from `VITE_RPC_<chainId>` if set, then the network's public RPCs, so a failing endpoint is skipped and
 * the app keeps working.
 */
export function RpcPage({ chainId }: { chainId: number }) {
  const version = useRpcVersion()
  const [network, setNetwork] = useState(chainId)
  const chain = V4_BY_ID.get(network)?.chain
  const mine = useMemo(() => getRpcUrls(network), [network, version])
  const counts = useMemo(() => new Map(V4_CHAINS.map((c) => [c.chain.id, getRpcUrls(c.chain.id).length])), [version])
  const env = envRpcUrl(network)
  const defaults = defaultRpcUrls(network)
  const builtIn = [...(env ? [{ url: env, label: 'from VITE_RPC_' + network }] : []), ...defaults.map((url) => ({ url, label: 'public' }))]
    .filter((b, i, all) => all.findIndex((x) => endpointKey(x.url) === endpointKey(b.url)) === i && !mine.some((m) => endpointKey(m) === endpointKey(b.url)))

  const [tests, setTests] = useState<Record<string, Status>>({})
  const [input, setInput] = useState('')
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const [adding, setAdding] = useState(false)
  const [confirmingReset, setConfirmingReset] = useState(false)
  const [removing, setRemoving] = useState<string>()

  const test = async (url: string) => {
    const key = `${network}|${url}`
    setTests((t) => ({ ...t, [key]: 'testing' }))
    const result = await testRpc(url, network)
    setTests((t) => ({ ...t, [key]: result }))
    return result
  }
  const statusOf = (url: string) => tests[`${network}|${url}`]

  const add = async (ev: React.FormEvent) => {
    ev.preventDefault()
    setNotice(undefined)
    const { url, error: bad } = parseRpcUrl(input)
    if (!url) return setError(bad)
    if (mine.some((m) => endpointKey(m) === endpointKey(url))) return setError('This URL is already in your list.')
    setError(undefined)
    setAdding(true)
    const result = await test(url)
    setAdding(false)
    if (result.wrongChain) return setError(`That endpoint serves chain ${result.chainId}, not ${chain?.name ?? network} (${network}). It was not added.`)
    setRpcUrls(network, [...mine, url])
    setInput('')
    setNotice(result.ok
      ? `Added. It is tried after your ${mine.length} earlier ${mine.length === 1 ? 'URL' : 'URLs'}.`
      : `Added, but it could not be reached from this browser (${result.error}). The app will skip it while it fails and use the next one.`)
  }
  const move = (i: number, by: -1 | 1) => {
    const next = [...mine]
    ;[next[i], next[i + by]] = [next[i + by], next[i]]
    setRpcUrls(network, next)
  }
  const testAll = () => [...mine, ...builtIn.map((b) => b.url)].forEach((u) => void test(u))

  return (
    <>
      <div className="tx-page-head">
        <h1>RPC</h1>
        <span className="tag">{mine.length} custom · {mine.length + builtIn.length} tried on {chain?.name ?? network}</span>
      </div>
      <section className="card">
        <p className="muted" style={{ margin: 0 }}>
          The RPC endpoints the whole app reads from, per network. They are tried in order: if one cannot be reached or fails, the next is used, so the app keeps working. Yours come first, then the built-in ones below. Changes apply at once. Kept in this browser only and sent nowhere but to the endpoint itself; a transaction you send is submitted by your wallet through its own RPC.
        </p>
      </section>

      <section className="card stack" aria-labelledby="rpc-net-title">
        <h2 className="card-title" id="rpc-net-title">Network</h2>
        <div className="field">
          <label className="sr-only" htmlFor="rpc-network">Network</label>
          <select id="rpc-network" className="input" value={network} onChange={(e) => { setNetwork(Number(e.target.value)); setError(undefined); setNotice(undefined) }}>
            {V4_CHAINS.map(({ chain: c }) => <option key={c.id} value={c.id}>{c.name}{counts.get(c.id) ? ` (${counts.get(c.id)} custom)` : ''}</option>)}
          </select>
        </div>
      </section>

      <section className="card" aria-labelledby="rpc-mine-title">
        <div className="card-head">
          <h2 className="card-title" id="rpc-mine-title">Your RPCs for {chain?.name ?? network}</h2>
          <button className="btn btn-sm" onClick={testAll}>Test all</button>
        </div>
        {mine.length === 0
          ? <p className="muted" style={{ margin: 0 }}>None yet. Only the built-in RPCs below are used.</p>
          : (
            <ul className="tx-list">
              {mine.map((url, i) => (
                <Row key={url} index={i + 1} url={url} status={statusOf(url)} onTest={() => void test(url)}>
                  <button className="btn btn-ghost btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up" title="Try earlier">↑</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => move(i, 1)} disabled={i === mine.length - 1} aria-label="Move down" title="Try later">↓</button>
                  {removing === url ? (
                    <>
                      <button className="btn btn-sm btn-danger" onClick={() => { setRpcUrls(network, mine.filter((m) => m !== url)); setRemoving(undefined) }}>Confirm remove</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => setRemoving(undefined)}>Keep</button>
                    </>
                  ) : <button className="btn btn-ghost btn-sm" onClick={() => setRemoving(url)}>Remove</button>}
                </Row>
              ))}
            </ul>
          )}
        <form className="stack" onSubmit={add} style={{ marginTop: 'var(--space-4)' }} aria-label="Add an RPC">
          <div className="field">
            <label className="field-label" htmlFor="rpc-url">Add an RPC URL (tried after the ones above)</label>
            <div className="tx-search">
              <input
                id="rpc-url" className="input mono" spellCheck={false} autoComplete="off" placeholder="https://… (an API key in the path is fine)"
                value={input} onChange={(e) => { setInput(e.target.value); setError(undefined) }} aria-invalid={Boolean(error)}
              />
              <button className="btn btn-accent" type="submit" disabled={!input.trim() || adding}>{adding ? 'Checking…' : 'Add'}</button>
            </div>
            {error && <span className="field-error" role="alert">{error}</span>}
          </div>
          {notice && <div className="notice notice-success" role="status">{notice}</div>}
        </form>
        {mine.length > 0 && (
          <div className="cluster" style={{ marginTop: 'var(--space-3)' }}>
            {confirmingReset ? (
              <>
                <button className="btn btn-sm btn-danger" onClick={() => { setRpcUrls(network, []); setConfirmingReset(false) }}>Confirm: use only the built-in RPCs</button>
                <button className="btn btn-ghost btn-sm" onClick={() => setConfirmingReset(false)}>Keep</button>
              </>
            ) : <button className="btn btn-ghost btn-sm" onClick={() => setConfirmingReset(true)}>Remove all custom RPCs for this network</button>}
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="rpc-builtin-title">
        <div className="card-head">
          <h2 className="card-title" id="rpc-builtin-title">Then, built in</h2>
          <span className="subtle">tried after yours, in this order</span>
        </div>
        {builtIn.length === 0
          ? <p className="muted" style={{ margin: 0 }}>None for this network: only your RPCs are used.</p>
          : <ul className="tx-list">{builtIn.map((b, i) => <Row key={b.url} index={mine.length + i + 1} url={b.url} label={b.label} status={statusOf(b.url)} onTest={() => void test(b.url)} />)}</ul>}
      </section>
    </>
  )
}
