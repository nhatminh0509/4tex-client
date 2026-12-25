import { useEffect, useRef, useState, type FormEvent } from 'react'
import { V4_BY_ID } from '../v4/chains'
import { frameHost, useFrameSnapshot } from '../bridge/frame-store'
import { lowerAddress } from '../lib/address-case'
import { loadDappUrl, parseDappUrl, saveDappUrl } from '../lib/dapp-url'
import { useT } from '../lib/i18n'
import { shortHex } from './ui'

/** How long a dapp gets to load and ask for the account before the page says what may be wrong. */
const SILENT_AFTER_MS = 10_000

/** Whether the dapp has been open for a while without asking for the account. */
function useSilent(asked: boolean): boolean {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), SILENT_AFTER_MS)
    return () => clearTimeout(timer)
  }, [])
  return late && !asked
}

/** An open dapp. Remounted, and so loaded again, when the account or network changes: a dapp reads a Safe's once. */
function OpenDapp({ url, address, chainId, onReload, onClose, onUseWalletConnect }: {
  url: string
  address: string
  chainId: number
  onReload: () => void
  onClose: () => void
  onUseWalletConnect: () => void
}) {
  const tr = useT()
  const frame = useRef<HTMLIFrameElement>(null)
  const { givenTo } = useFrameSnapshot()
  const silent = useSilent(Boolean(givenTo))

  useEffect(() => {
    frameHost.open(url)
    const receive = (e: MessageEvent) => {
      const source = frame.current?.contentWindow
      // Only the page in this frame, and only one with an origin of its own to answer to.
      if (!source || e.source !== source || e.origin === 'null') return
      frameHost.receive(e.data, e.origin, (response) => source.postMessage(response, e.origin))
    }
    window.addEventListener('message', receive)
    return () => {
      window.removeEventListener('message', receive)
      frameHost.open(undefined)
    }
  }, [url])

  return (
    <>
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="subtle break" role="status">
          {givenTo
            ? tr('{dapp} was given {address} on {chain}.', { dapp: givenTo, address: shortHex(lowerAddress(address)), chain: V4_BY_ID.get(chainId)?.chain.name ?? String(chainId) })
            : tr('Waiting for the dapp to ask for the account.')}
        </span>
        <span className="cluster">
          <button className="btn btn-sm" onClick={onReload}>{tr('Reload')}</button>
          <a className="btn btn-sm" href={url} target="_blank" rel="noreferrer noopener">{tr('Open in a new tab')}</a>
          <button className="btn btn-sm" onClick={onClose}>{tr('Close')}</button>
        </span>
      </div>
      {silent && (
        <div className="notice notice-warning stack">
          <span>
            {tr('The dapp has not asked for the account. If the frame below is blank or shows an error, the dapp does not let other sites embed it; if it loaded, it may not support Safe.')}
          </span>
          <button className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={onUseWalletConnect}>{tr('Connect it with WalletConnect')}</button>
        </div>
      )}
      {/* Without allow-top-navigation, so the dapp cannot replace this page with another one. */}
      <iframe
        ref={frame}
        className="dapp-frame"
        src={url}
        title={tr('The dapp opened in the bridge')}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads"
        allow="clipboard-write"
      />
      {givenTo && <span className="subtle">{tr("If the dapp still shows a connect button, choose Safe in its wallet list, or reload it. Some dapps, such as Aave, accept a Safe only on Safe's own site: connect those with WalletConnect.")}</span>}
    </>
  )
}

/** Opens a dapp on this page, connected to the account the bridge answers for. */
export function DappFrame({ address, chainId, onUseWalletConnect }: { address?: string; chainId?: number; onUseWalletConnect: () => void }) {
  const tr = useT()
  const [input, setInput] = useState(loadDappUrl)
  const [error, setError] = useState<string>()
  const [opened, setOpened] = useState<{ url: string; count: number }>()
  const open = (url: string) => setOpened((prev) => ({ url, count: (prev?.count ?? 0) + 1 }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const parsed = parseDappUrl(input, window.location.origin)
    if (!parsed.ok) return setError(tr(parsed.error))
    setError(undefined)
    setInput(parsed.url)
    saveDappUrl(parsed.url)
    open(parsed.url)
  }

  const supported = chainId !== undefined && V4_BY_ID.has(chainId)
  return (
    <>
      <form className="card stack" onSubmit={submit}>
        <div className="field">
          <label className="field-label" htmlFor="bridge-dapp-url">{tr("The dapp's link")}</label>
          <div className="cluster" style={{ flexWrap: 'nowrap' }}>
            <input
              id="bridge-dapp-url"
              className="input mono"
              style={{ flex: 1, minWidth: 0 }}
              placeholder="https://…"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
            <button className="btn btn-accent" type="submit" disabled={!input.trim()}>{tr('Open')}</button>
          </div>
          <span className="subtle">{tr('Works with dapps that support Safe and let other sites embed them. Check the link: the dapp sees your account as soon as it opens.')}</span>
        </div>
        {error && <div className="field-error">{error}</div>}
      </form>
      {opened && !address && <div className="notice notice-warning">{tr('Connect a wallet or impersonate an address first: the dapp is given that account when it opens.')}</div>}
      {opened && address && !supported && <div className="notice notice-warning">{tr('Your wallet is on a network this app does not support. Switch it to open the dapp.')}</div>}
      {opened && address && chainId !== undefined && supported && (
        <OpenDapp
          key={`${opened.count}:${address}:${chainId}`}
          url={opened.url}
          address={address}
          chainId={chainId}
          onReload={() => open(opened.url)}
          onClose={() => setOpened(undefined)}
          onUseWalletConnect={onUseWalletConnect}
        />
      )}
    </>
  )
}
