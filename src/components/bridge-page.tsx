import { useEffect, useState, type FormEvent } from 'react'
import { useAccount } from 'wagmi'
import { V4_BY_ID } from '../v4/chains'
import { lowerAddress } from '../lib/address-case'
import { loadBridgeMetadata, parseBridgeMetadata, resetBridgeMetadata, saveBridgeMetadata } from '../lib/bridge-metadata'
import { saveReviewRequests, useReviewRequests } from '../lib/bridge-review'
import { startBridge, useBridgeSnapshot, useBridgeStatus } from '../bridge/bridge-store'
import { describeRequest } from '../bridge/describe'
import type { BridgeSession, BridgeSessions, PendingProposal, PendingRequest } from '../bridge/sessions'
import { walletKitProjectId } from '../bridge/walletkit'
import { shortHex } from './ui'

const chainName = (id: number) => V4_BY_ID.get(id)?.chain.name ?? `Chain ${id}`
const chainOfCaip = (caip2: string) => {
  const id = Number(caip2.split(':')[1])
  return Number.isInteger(id) && id > 0 ? chainName(id) : caip2
}
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).split('\n')[0]
const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

function DappIcon({ icons }: { icons: string[] }) {
  const [failed, setFailed] = useState(false)
  const src = icons.find((i) => /^https?:\/\//.test(i))
  if (!src || failed) return <span className="bridge-icon bridge-icon-empty" aria-hidden />
  return <img className="bridge-icon" src={src} alt="" width={32} height={32} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
}

/** Runs one action at a time for a button group, keeping its error to show next to it. */
function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError(undefined)
    try {
      await fn()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, run }
}

function ProposalCard({ proposal, bridge, address }: { proposal: PendingProposal; bridge: BridgeSessions; address?: string }) {
  const action = useAction()
  const { check } = proposal
  const verified = proposal.validation === 'VALID' && !proposal.isScam
  const claimedHost = hostOf(proposal.url)
  const originHost = hostOf(proposal.origin)
  return (
    <section className="card card-raised stack" aria-label={`Connection request from ${proposal.name}`}>
      <div className="cluster">
        <DappIcon icons={proposal.icons} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 className="card-title break">{proposal.name || 'Unnamed dapp'} wants to connect</h2>
          <span className="subtle break">{proposal.url}</span>
        </div>
      </div>
      <div className="rows">
        <div className="row-kv">
          <span>Seen from</span>
          <span className="break">{proposal.origin || 'unknown origin'}</span>
        </div>
        <div className="row-kv">
          <span>Verification</span>
          <span>
            {proposal.isScam ? <span className="tag tag-danger">Known scam</span>
              : verified ? <span className="tag tag-success">Verified domain</span>
              : proposal.validation === 'INVALID' ? <span className="tag tag-danger">Domain mismatch</span>
              : <span className="tag tag-warning">Unverified</span>}
          </span>
        </div>
        <div className="row-kv">
          <span>Networks</span>
          <span>{proposal.requestedChains.map(chainOfCaip).join(', ') || 'none'}</span>
        </div>
        <div className="row-kv">
          <span>Methods</span>
          <span className="mono break">{proposal.requestedMethods.join(', ') || 'none'}</span>
        </div>
      </div>
      <p className="subtle" style={{ margin: 0 }}>
        The name, link and icon are what the dapp says about itself.
        {claimedHost && originHost && claimedHost !== originHost && ` It claims ${claimedHost} but the request came from ${originHost}.`}
      </p>
      {proposal.isScam && <div className="notice notice-danger">WalletConnect lists this domain as a scam. Reject it.</div>}
      {!check.ok && <div className="notice notice-danger">{check.reason}</div>}
      {check.ok && !address && <div className="notice notice-warning">Connect a wallet in this app first: the dapp is given its address.</div>}
      {check.ok && address && (
        <div className="notice notice-info">
          Approving gives the dapp <span className="mono">{shortHex(lowerAddress(address))}</span> on {check.chainIds.map(chainName).join(', ')}.
          Every signature and transaction it asks for still opens your wallet for approval.
        </div>
      )}
      {action.error && <div className="field-error">{action.error}</div>}
      <div className="cluster" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" disabled={action.busy} onClick={() => action.run(() => bridge.reject(proposal.id))}>Reject</button>
        <button
          className="btn btn-accent"
          disabled={action.busy || !check.ok || !address || proposal.isScam}
          onClick={() => action.run(() => bridge.approve(proposal.id, address))}
        >
          Approve
        </button>
      </div>
    </section>
  )
}

/** A signature or transaction a connected dapp asks for, waiting for the user before it reaches the wallet. */
function RequestCard({ request, bridge }: { request: PendingRequest; bridge: BridgeSessions }) {
  const chainId = Number(request.chainId.split(':')[1])
  const description = describeRequest(request.method, request.params, V4_BY_ID.get(chainId)?.chain.nativeCurrency.symbol)
  return (
    <section className="card card-raised stack" aria-label={`${description.title} for ${request.dappName || 'a dapp'}`}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 className="card-title">{description.title}</h2>
        <span className="tag tag-accent">{chainOfCaip(request.chainId)}</span>
      </div>
      <span className="subtle break">Asked by {request.dappName || 'a dapp'}{request.dappUrl && ` · ${request.dappUrl}`}</span>
      <div className="rows">
        {description.rows.map(([label, value]) => (
          <div className="row-kv" key={label}>
            <span>{label}</span>
            <span className="mono bridge-value">{value}</span>
          </div>
        ))}
      </div>
      <details>
        <summary className="subtle">Raw request ({request.method})</summary>
        <pre className="mono bridge-raw">{description.raw}</pre>
      </details>
      <p className="subtle" style={{ margin: 0 }}>Sending it to your wallet does not sign it: your wallet asks you to confirm it again.</p>
      <div className="cluster" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" onClick={() => bridge.rejectRequest(request.key)}>Reject</button>
        <button className="btn btn-accent" onClick={() => bridge.approveRequest(request.key)}>Send to wallet</button>
      </div>
    </section>
  )
}

/** Whether requests wait here for the user before reaching the wallet. */
function ReviewToggle() {
  const review = useReviewRequests()
  return (
    <label className="card cluster bridge-toggle">
      <input type="checkbox" checked={review} onChange={(e) => saveReviewRequests(e.target.checked)} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <strong>Review each request here first</strong>
        <span className="subtle" style={{ display: 'block' }}>
          {review
            ? 'Signatures and transactions wait on this page for your decision; then your wallet asks you again.'
            : 'Off: signatures and transactions go straight to your wallet, which still asks you to approve each one.'}
        </span>
      </span>
    </label>
  )
}

function SessionRow({ session, bridge }: { session: BridgeSession; bridge: BridgeSessions }) {
  const action = useAction()
  return (
    <li className="tx-item">
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="cluster" style={{ minWidth: 0 }}>
          <DappIcon icons={session.icons} />
          <span style={{ minWidth: 0 }}>
            <strong className="break">{session.name || 'Unnamed dapp'}</strong>
            <span className="subtle break" style={{ display: 'block' }}>
              {session.url} · {session.chainIds.map(chainName).join(', ')}
              {session.account && <> · <span className="mono">{shortHex(lowerAddress(session.account))}</span></>}
            </span>
            <span className="subtle" style={{ display: 'block' }}>Expires {new Date(session.expiry * 1000).toLocaleString()}</span>
          </span>
        </span>
        <button className="btn btn-sm" disabled={action.busy} onClick={() => action.run(() => bridge.disconnect(session.topic))}>Disconnect</button>
      </div>
      {action.error && <div className="field-error">{action.error}</div>}
    </li>
  )
}

function PairForm({ bridge }: { bridge: BridgeSessions }) {
  const [uri, setUri] = useState('')
  const [sent, setSent] = useState(false)
  const action = useAction()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSent(false)
    void action.run(async () => {
      await bridge.pair(uri)
      setUri('')
      setSent(true)
    })
  }
  return (
    <form className="card stack" onSubmit={submit}>
      <div className="field">
        <label className="field-label" htmlFor="bridge-uri">WalletConnect link from the dapp</label>
        <input
          id="bridge-uri"
          className="input mono"
          placeholder="wc:…@2?relay-protocol=irn&symKey=…"
          value={uri}
          onChange={(e) => { setUri(e.target.value); setSent(false) }}
          autoComplete="off"
          spellCheck={false}
        />
        <span className="subtle">In the dapp, choose WalletConnect and copy the link under its QR code.</span>
      </div>
      {action.error && <div className="field-error">{action.error}</div>}
      {sent && <div className="notice notice-success">Paired. The dapp's connection request appears above in a moment.</div>}
      <div className="cluster" style={{ justifyContent: 'flex-end' }}>
        <button className="btn btn-accent" type="submit" disabled={action.busy || !uri.trim()}>Connect to dapp</button>
      </div>
    </form>
  )
}

function MetadataForm({ started }: { started: boolean }) {
  const [saved, setSaved] = useState(loadBridgeMetadata)
  const [form, setForm] = useState(() => ({ name: saved.name, description: saved.description, url: saved.url, icon: saved.icons[0] ?? '' }))
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => { setForm({ ...form, [key]: e.target.value }); setNotice(undefined) }
  const applies = started ? ' It applies after you reload the page.' : ''

  const save = (e: FormEvent) => {
    e.preventDefault()
    const parsed = parseBridgeMetadata(form)
    if (!parsed.ok) return setError(parsed.error)
    setError(undefined)
    saveBridgeMetadata(parsed.metadata)
    setSaved(parsed.metadata)
    setNotice(`Saved.${applies}`)
  }
  const reset = () => {
    const m = resetBridgeMetadata()
    setSaved(m)
    setForm({ name: m.name, description: m.description, url: m.url, icon: '' })
    setError(undefined)
    setNotice(`Back to the default.${applies}`)
  }

  return (
    <form className="card stack" onSubmit={save}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 className="card-title">How the bridge presents itself</h2>
      </div>
      <p className="subtle" style={{ margin: 0 }}>
        Dapps show this as the wallet's name, link and icon. Nobody verifies it; it only labels this bridge.
      </p>
      <div className="grid-2">
        <div className="field">
          <label className="field-label" htmlFor="bridge-name">Name</label>
          <input id="bridge-name" className="input" value={form.name} onChange={set('name')} maxLength={64} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="bridge-url">URL</label>
          <input id="bridge-url" className="input" value={form.url} onChange={set('url')} placeholder="https://…" />
        </div>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="bridge-description">Description</label>
        <input id="bridge-description" className="input" value={form.description} onChange={set('description')} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="bridge-icon">Icon URL (optional)</label>
        <input id="bridge-icon" className="input" value={form.icon} onChange={set('icon')} placeholder="https://…/icon.png" />
      </div>
      {error && <div className="field-error">{error}</div>}
      {notice && <div className="notice notice-success">{notice}</div>}
      <div className="cluster" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" type="button" onClick={reset}>Reset</button>
        <button className="btn btn-accent" type="submit">Save</button>
      </div>
    </form>
  )
}

/**
 * The Wallet Connect bridge: this app acts as a WalletConnect wallet for another dapp, holding no key. The user
 * pastes the dapp's pairing link, approves each session, and every request is forwarded to the wallet connected
 * here, which asks for approval again.
 */
export function BridgePage({ chainId, onConnect }: { chainId: number; onConnect: () => void }) {
  const status = useBridgeStatus()
  const bridge = status.state === 'ready' ? status.bridge : undefined
  const { proposals, sessions, requests } = useBridgeSnapshot(bridge)
  const { address, isConnected, chainId: walletChainId } = useAccount()

  useEffect(() => {
    if (walletKitProjectId) startBridge(loadBridgeMetadata())
  }, [])

  return (
    <>
      <div className="intro">
        <h1>Wallet Connect Bridge</h1>
        <p className="muted">
          Connect another dapp to the wallet you use here. This page acts as a WalletConnect wallet but holds no key:
          each request goes to your connected wallet, which asks you to approve it.
        </p>
      </div>

      {!walletKitProjectId && (
        <div className="notice notice-warning">The bridge is off: set VITE_WALLETKIT_PROJECT_ID in .env and restart the dev server.</div>
      )}

      <div className="card cluster" style={{ justifyContent: 'space-between' }}>
        {isConnected && address ? (
          <>
            <span>Forwarding to <span className="mono">{shortHex(lowerAddress(address))}</span> on {walletChainId ? chainName(walletChainId) : 'an unknown network'}</span>
            {walletChainId !== undefined && walletChainId !== chainId && <span className="tag tag-warning">App network is {chainName(chainId)}</span>}
          </>
        ) : (
          <>
            <span className="muted">No wallet connected. Dapps can pair, but nothing can be approved or signed until you connect one.</span>
            <button className="btn btn-soft" onClick={onConnect}>Connect</button>
          </>
        )}
      </div>

      {status.state === 'starting' && <div className="card muted cluster" role="status"><span className="spinner" aria-hidden /> Starting the bridge</div>}
      {status.state === 'error' && (
        <div className="notice notice-danger cluster" style={{ justifyContent: 'space-between' }}>
          <span>{status.error}</span>
          <button className="btn btn-sm" onClick={() => startBridge(loadBridgeMetadata())}>Retry</button>
        </div>
      )}

      {bridge && requests.map((r) => <RequestCard key={r.key} request={r} bridge={bridge} />)}
      {bridge && proposals.map((p) => <ProposalCard key={p.id} proposal={p} bridge={bridge} address={address} />)}
      {bridge && <PairForm bridge={bridge} />}
      <ReviewToggle />

      {bridge && (
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Connected dapps</h2>
            <span className="subtle">{sessions.length}</span>
          </div>
          {sessions.length === 0
            ? <p className="subtle" style={{ margin: 0 }}>No dapp is connected through the bridge.</p>
            : <ul className="tx-list">{sessions.map((s) => <SessionRow key={s.topic} session={s} bridge={bridge} />)}</ul>}
        </section>
      )}

      <MetadataForm started={status.state === 'ready'} />
    </>
  )
}
