import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useAccount } from 'wagmi'
import { isAddress, type Address, type Hex } from 'viem'
import { V4_BY_ID } from '../v4/chains'
import { lowerAddress } from '../lib/address-case'
import { loadBridgeMetadata, parseBridgeMetadata, resetBridgeMetadata, saveBridgeMetadata } from '../lib/bridge-metadata'
import { saveReviewRequests, useReviewRequests } from '../lib/bridge-review'
import { BRIDGE_TABS, type BridgeTab } from '../lib/hash-route'
import { t, useT } from '../lib/i18n'
import { setBridgeChain, startBridge, useBridgeSnapshot, useBridgeStatus } from '../bridge/bridge-store'
import { describeRequest } from '../bridge/describe'
import { withEditedCalldata, type EditedCalldata } from '../bridge/forward'
import { frameHost, useFrameSnapshot } from '../bridge/frame-store'
import {
  clearSimulations, setImpersonatedAddress, useImpersonatedAddress, useSimulations, type SimulationEntry,
} from '../bridge/impersonation'
import type { BridgeSession, BridgeSessions, PendingProposal } from '../bridge/sessions'
import { walletKitProjectId } from '../bridge/walletkit'
import { TransactionCall, editsAreValid } from './argument-calls'
import { DappFrame } from './bridge-iframe'
import { CopyButton, shortHex } from './ui'

const chainName = (id: number) => V4_BY_ID.get(id)?.chain.name ?? t('Chain {id}', { id })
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

function ProposalCard({ proposal, bridge, address, impersonating }: { proposal: PendingProposal; bridge: BridgeSessions; address?: string; impersonating: boolean }) {
  const tr = useT()
  const action = useAction()
  const { check } = proposal
  const verified = proposal.validation === 'VALID' && !proposal.isScam
  const claimedHost = hostOf(proposal.url)
  const originHost = hostOf(proposal.origin)
  return (
    <section className="card card-raised stack" aria-label={tr('Connection request from {name}', { name: proposal.name })}>
      <div className="cluster">
        <DappIcon icons={proposal.icons} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 className="card-title break">{tr('{name} wants to connect', { name: proposal.name || tr('Unnamed dapp') })}</h2>
          <span className="subtle break">{proposal.url}</span>
        </div>
      </div>
      <div className="rows">
        <div className="row-kv">
          <span>{tr('Seen from')}</span>
          <span className="break">{proposal.origin || tr('unknown origin')}</span>
        </div>
        <div className="row-kv">
          <span>{tr('Verification')}</span>
          <span>
            {proposal.isScam ? <span className="tag tag-danger">{tr('Known scam')}</span>
              : verified ? <span className="tag tag-success">{tr('Verified domain')}</span>
              : proposal.validation === 'INVALID' ? <span className="tag tag-danger">{tr('Domain mismatch')}</span>
              : <span className="tag tag-warning">{tr('Unverified')}</span>}
          </span>
        </div>
        <div className="row-kv">
          <span>{tr('Networks')}</span>
          <span>{proposal.requestedChains.map(chainOfCaip).join(', ') || tr('none')}</span>
        </div>
        <div className="row-kv">
          <span>{tr('Methods')}</span>
          <span className="mono break">{proposal.requestedMethods.join(', ') || tr('none')}</span>
        </div>
      </div>
      <p className="subtle" style={{ margin: 0 }}>
        {tr('The name, link and icon are what the dapp says about itself.')}
        {claimedHost && originHost && claimedHost !== originHost && ` ${tr('It claims {claimed} but the request came from {origin}.', { claimed: claimedHost, origin: originHost })}`}
      </p>
      {proposal.isScam && <div className="notice notice-danger">{tr('WalletConnect lists this domain as a scam. Reject it.')}</div>}
      {!check.ok && <div className="notice notice-danger">{check.reason}</div>}
      {check.ok && !address && <div className="notice notice-warning">{tr('Connect a wallet in this app first: the dapp is given its address.')}</div>}
      {check.ok && address && (
        <div className="notice notice-info">
          {tr('Approving gives the dapp {address} on {chains}.', { address: shortHex(lowerAddress(address)), chains: check.chainIds.map(chainName).join(', ') })}
          {impersonating
            ? ` ${tr('This address is impersonated: its transactions are only simulated and its signatures refused.')}`
            : ` ${tr('Every signature and transaction it asks for still opens your wallet for approval.')}`}
        </div>
      )}
      {action.error && <div className="field-error">{action.error}</div>}
      <div className="cluster" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" disabled={action.busy} onClick={() => action.run(() => bridge.reject(proposal.id))}>{tr('Reject')}</button>
        <button
          className="btn btn-accent"
          disabled={action.busy || !check.ok || !address || proposal.isScam}
          onClick={() => action.run(() => bridge.approve(proposal.id, address))}
        >
          {tr('Approve')}
        </button>
      </div>
    </section>
  )
}

type ReviewedRequest = {
  method: string
  chainId: string
  /** The parameters of each wallet call: more than one for a batch of transactions. */
  calls: unknown[]
  dappName: string
  dappUrl?: string
  /** What the user should know about where it comes from. */
  warning?: string
}

/**
 * A signature or transaction a connected dapp asks for, waiting for the user before it reaches the wallet. The values
 * in a transaction's calldata can be changed first; the card then shows the transaction as it will be sent.
 */
function RequestCard({ request, impersonating, onApprove, onReject }: {
  request: ReviewedRequest
  impersonating: boolean
  onApprove: (calldata: EditedCalldata) => void
  onReject: () => void
}) {
  const tr = useT()
  const uid = useId()
  const formIdOf = (index: number) => `${uid}-edits-${index}`
  const [edits, setEdits] = useState<EditedCalldata>([])
  const edit = (index: number, data: Hex | undefined) => setEdits((now) => request.calls.map((_, i) => (i === index ? data : now[i])))
  const card = useRef<HTMLElement>(null)
  // The dapp in the iframe is on this page too, so the user may be looking at a part of it far from here.
  useEffect(() => {
    const top = card.current?.getBoundingClientRect().top ?? 0
    if (top < 0 || top > window.innerHeight / 2) card.current?.scrollIntoView({ block: 'start' })
  }, [])
  const chainId = Number(request.chainId.split(':')[1])
  const calls = request.calls.map((params, index) => withEditedCalldata(request.method, params, edits[index]))
  const descriptions = calls.map((params) => describeRequest(request.method, params, V4_BY_ID.get(chainId)?.chain.nativeCurrency.symbol))
  const total = descriptions.length
  const title = total === 1 ? descriptions[0].title : tr('Send {n} transactions', { n: total })
  return (
    <section ref={card} className="card card-raised stack bridge-request" aria-label={`${title} for ${request.dappName || tr('a dapp')}`}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 className="card-title">{title}</h2>
        <span className="tag tag-accent">{chainOfCaip(request.chainId)}</span>
      </div>
      <span className="subtle break">{tr('Asked by {dapp}', { dapp: request.dappName || tr('a dapp') })}{request.dappUrl && ` · ${request.dappUrl}`}</span>
      {request.warning && <div className="notice notice-danger">{request.warning}</div>}
      {descriptions.map((description, index) => (
        <div className="stack" key={index}>
          {total > 1 && <strong>{tr('Transaction {step} of {total}', { step: index + 1, total })}</strong>}
          <div className="rows">
            {description.rows.map(([label, value]) => (
              <div className="row-kv" key={label}>
                <span>{label}</span>
                <span className="mono bridge-value">{value}</span>
              </div>
            ))}
          </div>
          {description.call && (
            <TransactionCall
              chainId={chainId}
              to={description.call.to}
              data={description.call.data}
              edit={{ formId: formIdOf(index), changed: calls[index] !== request.calls[index], onChange: (data) => edit(index, data) }}
            />
          )}
          {calls[index] !== request.calls[index] && (
            <div className="notice notice-warning">
              {tr('You changed this call: it goes on with your values, and the gas is estimated again. The dapp may still show what it asked for.')}
            </div>
          )}
          <details>
            <summary className="subtle">{tr('Raw request ({method})', { method: request.method })}</summary>
            <pre className="mono bridge-raw">{description.raw}</pre>
          </details>
        </div>
      ))}
      {total > 1 && !impersonating && (
        <div className="notice notice-warning">
          {tr('The dapp expects these to succeed or fail together, but your wallet sends them one by one, each after the one before is confirmed. If one fails, the ones already sent stay.')}
        </div>
      )}
      <p className="subtle" style={{ margin: 0 }}>
        {impersonating
          ? tr('The bridge holds no key for the impersonated address: a transaction is only simulated, a signature is refused. The dapp is told either way.')
          : tr('Sending it to your wallet does not sign it: your wallet asks you to confirm it again.')}
      </p>
      <div className="cluster" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" onClick={onReject}>{tr('Reject')}</button>
        <button className="btn btn-accent" onClick={() => { if (calls.every((_, index) => editsAreValid(formIdOf(index)))) onApprove(edits) }}>
          {!impersonating ? tr('Send to wallet') : request.method === 'eth_sendTransaction' ? tr('Simulate') : tr('Continue')}
        </button>
      </div>
    </section>
  )
}

/**
 * Who the dapps see: the wallet connected in this app, or any address impersonated on the app's network, whose
 * transactions are simulated instead of sent.
 */
function IdentityCard({ chainId, onConnect }: { chainId: number; onConnect: () => void }) {
  const tr = useT()
  const { address, isConnected, chainId: walletChainId } = useAccount()
  const impersonated = useImpersonatedAddress()
  const [mode, setMode] = useState<'wallet' | 'impersonate'>(impersonated ? 'impersonate' : 'wallet')
  const [input, setInput] = useState(impersonated ?? '')
  const [error, setError] = useState<string>()

  const useWallet = () => {
    setMode('wallet')
    setError(undefined)
    setImpersonatedAddress(undefined)
  }
  const impersonate = (e: FormEvent) => {
    e.preventDefault()
    const value = input.trim()
    if (!isAddress(value, { strict: false })) return setError(tr('Enter a 0x address of 40 hex characters.'))
    setError(undefined)
    setImpersonatedAddress(value as Address)
  }

  return (
    <section className="card stack" aria-label={tr('Account shown to dapps')}>
      <div className="segmented segmented-sm" role="group" aria-label={tr('Account shown to dapps')} style={{ alignSelf: 'flex-start' }}>
        <button type="button" aria-pressed={mode === 'wallet'} onClick={useWallet}>{tr('Connected wallet')}</button>
        <button type="button" aria-pressed={mode === 'impersonate'} onClick={() => setMode('impersonate')}>{tr('Impersonate an address')}</button>
      </div>

      {mode === 'wallet' && (isConnected && address ? (
        <div className="cluster" style={{ justifyContent: 'space-between' }}>
          <span>{tr('Forwarding to {address} on {chain}', { address: shortHex(lowerAddress(address)), chain: walletChainId ? chainName(walletChainId) : tr('an unknown network') })}</span>
          {walletChainId !== undefined && walletChainId !== chainId && <span className="tag tag-warning">{tr('App network is {chain}', { chain: chainName(chainId) })}</span>}
        </div>
      ) : (
        <div className="cluster" style={{ justifyContent: 'space-between' }}>
          <span className="muted">{tr('No wallet connected. Dapps can pair, but nothing can be approved or signed until you connect one.')}</span>
          <button className="btn btn-soft" onClick={onConnect}>{tr('Connect')}</button>
        </div>
      ))}

      {mode === 'impersonate' && (
        <form className="stack" onSubmit={impersonate}>
          <div className="field">
            <label className="field-label" htmlFor="bridge-impersonate">{tr('Address to impersonate')}</label>
            <div className="cluster" style={{ flexWrap: 'nowrap' }}>
              <input
                id="bridge-impersonate"
                className="input mono"
                style={{ flex: 1, minWidth: 0 }}
                placeholder="0x…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <button className="btn btn-accent" type="submit" disabled={!input.trim()}>{tr('Impersonate')}</button>
            </div>
          </div>
          {error && <div className="field-error">{error}</div>}
          {impersonated ? (
            <div className="notice notice-info">
              {tr('Dapps see {address} on {chain} (the network selected in the header).', { address: lowerAddress(impersonated), chain: chainName(chainId) })}{' '}
              {tr('Transactions are simulated with eth_call and never sent; signature requests are shown and refused.')}
            </div>
          ) : (
            <div className="notice notice-warning">{tr('Enter an address: until then the bridge answers for no account.')}</div>
          )}
        </form>
      )}
    </section>
  )
}

function OutcomeTag({ outcome }: { outcome: SimulationEntry['outcome'] }) {
  const tr = useT()
  if (outcome.status === 'success') return <span className="tag tag-success">{tr('Would succeed')}</span>
  if (outcome.status === 'reverted') return <span className="tag tag-danger">{tr('Would revert')}</span>
  if (outcome.status === 'failed') return <span className="tag tag-warning">{tr('Simulation failed')}</span>
  return <span className="tag">{tr('Signature refused')}</span>
}

/** What happened to the requests made while impersonating, newest first. */
function SimulationLog() {
  const tr = useT()
  const entries = useSimulations()
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="card-title">{tr('Simulations')}</h2>
        {entries.length > 0 && <button className="btn btn-sm" onClick={clearSimulations}>{tr('Clear')}</button>}
      </div>
      {entries.length === 0 ? (
        <p className="subtle" style={{ margin: 0 }}>{tr('Transactions and signatures a dapp asks for while impersonating appear here.')}</p>
      ) : (
        <ul className="tx-list">
          {entries.map((entry) => {
            const { outcome } = entry
            return (
              <li className="tx-item" key={entry.id}>
                <div className="cluster" style={{ justifyContent: 'space-between' }}>
                  <strong>
                    {entry.description.title}
                    {entry.step && ` · ${tr('{step} of {total}', { step: entry.step.index + 1, total: entry.step.total })}`}
                  </strong>
                  <OutcomeTag outcome={outcome} />
                </div>
                <span className="subtle">
                  {chainName(entry.chainId)} · {tr('as')} <span className="mono">{shortHex(lowerAddress(entry.address))}</span> · {new Date(entry.at).toLocaleTimeString()}
                </span>
                {entry.functionName && <span className="mono break">{entry.functionName}</span>}
                <div className="rows">
                  {entry.description.rows.map(([label, value]) => (
                    <div className="row-kv" key={label}>
                      <span>{label}</span>
                      <span className="mono bridge-value">{value}</span>
                    </div>
                  ))}
                  {outcome.status === 'success' && (
                    <>
                      {outcome.gas !== undefined && (
                        <div className="row-kv"><span>{tr('Estimated gas')}</span><span className="mono">{outcome.gas.toString()}</span></div>
                      )}
                      <div className="row-kv">
                        <span>{tr('Return data')}</span>
                        <span className="cluster" style={{ justifyContent: 'flex-end' }}>
                          <span className="mono">{outcome.returnData === '0x' ? tr('none') : shortHex(outcome.returnData, 18, 8)}</span>
                          {outcome.returnData !== '0x' && <CopyButton value={outcome.returnData} label={tr('Copy the return data')} />}
                        </span>
                      </div>
                    </>
                  )}
                </div>
                {(outcome.status === 'reverted' || outcome.status === 'failed') && (
                  <div className={`notice ${outcome.status === 'reverted' ? 'notice-danger' : 'notice-warning'} mono`}>{outcome.reason}</div>
                )}
                {entry.description.call && <TransactionCall chainId={entry.chainId} to={entry.description.call.to} data={entry.description.call.data} />}
                <details>
                  <summary className="subtle">{tr('Raw request ({method})', { method: entry.method })}</summary>
                  <pre className="mono bridge-raw">{entry.description.raw}</pre>
                </details>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Whether requests wait here for the user before reaching the wallet. */
function ReviewToggle() {
  const tr = useT()
  const review = useReviewRequests()
  return (
    <label className="card cluster bridge-toggle">
      <input type="checkbox" checked={review} onChange={(e) => saveReviewRequests(e.target.checked)} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <strong>{tr('Review each request here first')}</strong>
        <span className="subtle" style={{ display: 'block' }}>
          {review
            ? tr('Signatures and transactions wait on this page for your decision; then your wallet asks you again.')
            : tr('Off: signatures and transactions go straight to your wallet, which still asks you to approve each one.')}
        </span>
      </span>
    </label>
  )
}

function SessionRow({ session, bridge }: { session: BridgeSession; bridge: BridgeSessions }) {
  const tr = useT()
  const action = useAction()
  return (
    <li className="tx-item">
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="cluster" style={{ minWidth: 0 }}>
          <DappIcon icons={session.icons} />
          <span style={{ minWidth: 0 }}>
            <strong className="break">{session.name || tr('Unnamed dapp')}</strong>
            <span className="subtle break" style={{ display: 'block' }}>
              {session.url} · {session.chainIds.map(chainName).join(', ')}
              {session.account && <> · <span className="mono">{shortHex(lowerAddress(session.account))}</span></>}
            </span>
            <span className="subtle" style={{ display: 'block' }}>{tr('Expires {time}', { time: new Date(session.expiry * 1000).toLocaleString() })}</span>
          </span>
        </span>
        <button className="btn btn-sm" disabled={action.busy} onClick={() => action.run(() => bridge.disconnect(session.topic))}>{tr('Disconnect')}</button>
      </div>
      {action.error && <div className="field-error">{action.error}</div>}
    </li>
  )
}

function PairForm({ bridge }: { bridge: BridgeSessions }) {
  const tr = useT()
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
        <label className="field-label" htmlFor="bridge-uri">{tr('WalletConnect link from the dapp')}</label>
        <input
          id="bridge-uri"
          className="input mono"
          placeholder="wc:…@2?relay-protocol=irn&symKey=…"
          value={uri}
          onChange={(e) => { setUri(e.target.value); setSent(false) }}
          autoComplete="off"
          spellCheck={false}
        />
        <span className="subtle">{tr('In the dapp, choose WalletConnect and copy the link under its QR code.')}</span>
      </div>
      {action.error && <div className="field-error">{action.error}</div>}
      {sent && <div className="notice notice-success">{tr("Paired. The dapp's connection request appears above in a moment.")}</div>}
      <div className="cluster" style={{ justifyContent: 'flex-end' }}>
        <button className="btn btn-accent" type="submit" disabled={action.busy || !uri.trim()}>{tr('Connect to dapp')}</button>
      </div>
    </form>
  )
}

function MetadataForm({ started }: { started: boolean }) {
  const tr = useT()
  const [saved, setSaved] = useState(loadBridgeMetadata)
  const [form, setForm] = useState(() => ({ name: saved.name, description: saved.description, url: saved.url, icon: saved.icons[0] ?? '' }))
  const [error, setError] = useState<string>()
  const [notice, setNotice] = useState<string>()
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => { setForm({ ...form, [key]: e.target.value }); setNotice(undefined) }
  const applies = started ? ` ${tr('It applies after you reload the page.')}` : ''

  const save = (e: FormEvent) => {
    e.preventDefault()
    const parsed = parseBridgeMetadata(form)
    if (!parsed.ok) return setError(parsed.error)
    setError(undefined)
    saveBridgeMetadata(parsed.metadata)
    setSaved(parsed.metadata)
    setNotice(`${tr('Saved.')}${applies}`)
  }
  const reset = () => {
    const m = resetBridgeMetadata()
    setSaved(m)
    setForm({ name: m.name, description: m.description, url: m.url, icon: '' })
    setError(undefined)
    setNotice(`${tr('Back to the default.')}${applies}`)
  }

  return (
    <form className="card stack" onSubmit={save}>
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 className="card-title">{tr('How the bridge presents itself')}</h2>
      </div>
      <p className="subtle" style={{ margin: 0 }}>
        {tr('Dapps show this as the wallet\'s name, link and icon. Nobody verifies it; it only labels this bridge.')}
      </p>
      <div className="grid-2">
        <div className="field">
          <label className="field-label" htmlFor="bridge-name">{tr('Name')}</label>
          <input id="bridge-name" className="input" value={form.name} onChange={set('name')} maxLength={64} />
        </div>
        <div className="field">
          <label className="field-label" htmlFor="bridge-url">{tr('URL')}</label>
          <input id="bridge-url" className="input" value={form.url} onChange={set('url')} placeholder="https://…" />
        </div>
      </div>
      <div className="field">
        <label className="field-label" htmlFor="bridge-description">{tr('Description')}</label>
        <input id="bridge-description" className="input" value={form.description} onChange={set('description')} />
      </div>
      <div className="field">
        <label className="field-label" htmlFor="bridge-icon">{tr('Icon URL (optional)')}</label>
        <input id="bridge-icon" className="input" value={form.icon} onChange={set('icon')} placeholder="https://…/icon.png" />
      </div>
      {error && <div className="field-error">{error}</div>}
      {notice && <div className="notice notice-success">{notice}</div>}
      <div className="cluster" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" type="button" onClick={reset}>{tr('Reset')}</button>
        <button className="btn btn-accent" type="submit">{tr('Save')}</button>
      </div>
    </form>
  )
}

const TAB_LABELS: Record<BridgeTab, string> = { walletconnect: 'WalletConnect', iframe: 'Iframe' }

/**
 * The bridge: this app acts as a wallet for another dapp, holding no key. The dapp connects over WalletConnect,
 * with the pairing link the user pastes, or is opened in an iframe on this page. Every request is forwarded to the
 * wallet connected here, which asks for approval again. Or the dapp is shown any address, whose transactions are
 * simulated.
 */
export function BridgePage({ chainId, tab, onTabChange, onConnect }: {
  chainId: number
  tab: BridgeTab
  onTabChange: (tab: BridgeTab) => void
  onConnect: () => void
}) {
  const tr = useT()
  const status = useBridgeStatus()
  const bridge = status.state === 'ready' ? status.bridge : undefined
  const { proposals, sessions, requests } = useBridgeSnapshot(bridge)
  const frame = useFrameSnapshot()
  const { address, chainId: walletChainId } = useAccount()
  const impersonated = useImpersonatedAddress()
  const impersonating = Boolean(impersonated)
  const simulations = useSimulations()
  // The account a new session is approved with.
  const sessionAddress = impersonated ?? address

  // Declared before the start, so an impersonated address knows its network from the first request.
  useEffect(() => { setBridgeChain(chainId) }, [chainId])
  useEffect(() => {
    if (walletKitProjectId) startBridge(loadBridgeMetadata())
  }, [])

  // Both tabs are one tree with parts hidden, so a dapp open in the iframe keeps running while the other tab is
  // shown, and a request from either way of connecting shows on both.
  const inFrame = tab === 'iframe'
  return (
    <>
      <div className="intro">
        <h1>{tr('Wallet Connect Bridge')}</h1>
        <p className="muted">
          {inFrame
            ? tr('Open a dapp inside this page and it connects by itself, if it supports Safe: it takes your account for a Safe wallet. This page holds no key: requests go to your connected wallet, or, for an impersonated address, transactions are only simulated.')
            : tr('Connect another dapp to the wallet you use here, or show it any address. This page acts as a WalletConnect wallet but holds no key: requests go to your connected wallet, which asks you to approve them, or, for an impersonated address, transactions are only simulated.')}
        </p>
      </div>
      <nav className="tx-tabs" role="tablist" aria-label={tr('Ways to connect a dapp')}>
        {BRIDGE_TABS.map((id) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => onTabChange(id)}>{TAB_LABELS[id]}</button>
        ))}
      </nav>

      <div className={inFrame ? 'bridge-layout bridge-layout-frame' : 'bridge-layout'}>
        <div className="bridge-account">
          {bridge && requests.map((r) => (
            <RequestCard
              key={r.key}
              request={{ ...r, calls: [r.params] }}
              impersonating={impersonating}
              onApprove={(calldata) => bridge.approveRequest(r.key, calldata)}
              onReject={() => bridge.rejectRequest(r.key)}
            />
          ))}
          {frame.requests.map((r) => (
            <RequestCard
              key={r.key}
              request={{
                ...r,
                dappName: r.origin,
                warning: r.foreign ? tr('This comes from another site than the one you opened. Reject it unless you know why.') : undefined,
              }}
              impersonating={impersonating}
              onApprove={(calldata) => frameHost.approveRequest(r.key, calldata)}
              onReject={() => frameHost.rejectRequest(r.key)}
            />
          ))}
          {frame.confirming && (
            <div className="notice notice-info cluster" role="status">
              <span className="spinner" aria-hidden />
              <span>{tr('Waiting for transaction {step} of {total} to be confirmed. The next one opens your wallet after that.', frame.confirming)}</span>
            </div>
          )}
          <IdentityCard chainId={chainId} onConnect={onConnect} />
        </div>

        <div className="bridge-frame" hidden={!inFrame}>
          <DappFrame
            address={sessionAddress}
            chainId={impersonated ? chainId : walletChainId}
            onUseWalletConnect={() => onTabChange('walletconnect')}
          />
        </div>

        <div className="bridge-more">
          {!inFrame && (
            <>
              {!walletKitProjectId && (
                <div className="notice notice-warning">{tr('The bridge is off: set VITE_WALLETKIT_PROJECT_ID in .env and restart the dev server.')}</div>
              )}
              {status.state === 'starting' && <div className="card muted cluster" role="status"><span className="spinner" aria-hidden /> {tr('Starting the bridge')}</div>}
              {status.state === 'error' && (
                <div className="notice notice-danger cluster" style={{ justifyContent: 'space-between' }}>
                  <span>{status.error}</span>
                  <button className="btn btn-sm" onClick={() => startBridge(loadBridgeMetadata())}>{tr('Retry')}</button>
                </div>
              )}
              {bridge && proposals.map((p) => <ProposalCard key={p.id} proposal={p} bridge={bridge} address={sessionAddress} impersonating={impersonating} />)}
              {bridge && <PairForm bridge={bridge} />}
            </>
          )}
          <ReviewToggle />
          {(impersonated || simulations.length > 0) && <SimulationLog />}

          {!inFrame && bridge && (
            <section className="card">
              <div className="card-head">
                <h2 className="card-title">{tr('Connected dapps')}</h2>
                <span className="subtle">{sessions.length}</span>
              </div>
              {sessions.length === 0
                ? <p className="subtle" style={{ margin: 0 }}>{tr('No dapp is connected through the bridge.')}</p>
                : <ul className="tx-list">{sessions.map((s) => <SessionRow key={s.topic} session={s} bridge={bridge} />)}</ul>}
            </section>
          )}
          {!inFrame && <MetadataForm started={status.state === 'ready'} />}
        </div>
      </div>
    </>
  )
}
