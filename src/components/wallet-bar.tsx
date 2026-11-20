import { useState } from 'react'
import { useAccount, useConnect, useDisconnect, useSwitchChain } from 'wagmi'
import { wcProjectId } from '../wagmi'
import { lowerAddress } from '../lib/address-case'
import { addressHref } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { getV4Chain } from '../v4/chains'
import { CopyButton, Icon, Modal, shortHex, useDismissable } from './ui'
import { SettingsMenu } from './settings-menu'
import { ChainSelect } from './chain-select'

export function useConnectModal() {
  const [open, setOpen] = useState(false)
  return { open, show: () => setOpen(true), hide: () => setOpen(false) }
}

export function ConnectModal({ chainId, onClose }: { chainId: number; onClose: () => void }) {
  const tr = useT()
  const { connectors, connect, isPending, error } = useConnect()
  return (
    <Modal title={tr('Connect a wallet')} onClose={onClose}>
      {connectors.map((c) => (
        <button
          key={c.uid}
          className="wallet-option"
          disabled={isPending}
          onClick={() => connect({ connector: c, chainId }, { onSuccess: onClose })}
        >
          {c.type === 'walletConnect' ? <Icon.qr /> : <Icon.wallet />}
          <span style={{ flex: 1 }}>{c.name}</span>
          {isPending && <span className="spinner" aria-label={tr('Connecting')} />}
        </button>
      ))}
      {!wcProjectId && <div className="notice notice-info">{tr('WalletConnect is off: set VITE_WC_PROJECT_ID in .env.')}</div>}
      {error && <div className="notice notice-danger">{error.message.split('\n')[0]}</div>}
    </Modal>
  )
}

/** The network selector and the wallet button (connect, address menu, switch network, disconnect). */
export function WalletControls({ chainId, onChainChange, onConnect }: { chainId: number; onChainChange: (id: number) => void; onConnect: () => void }) {
  const tr = useT()
  const { address, isConnected, chainId: walletChainId } = useAccount()
  const { disconnect } = useDisconnect()
  const { switchChain, error: switchError, isPending: switching } = useSwitchChain()
  const menu = useDismissable<HTMLDivElement>()
  const explorer = getV4Chain(chainId).chain.blockExplorers?.default.url

  const selectChain = (id: number) => {
    onChainChange(id)
    if (isConnected && walletChainId !== id) switchChain({ chainId: id })
  }

  return (
    <div className="topbar-actions">
        <ChainSelect chainId={chainId} onChange={selectChain} />
        <SettingsMenu chainId={chainId} />
        {isConnected && address ? (
          <div className="popover-anchor" ref={menu.ref}>
            <button className="btn btn-outline" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
              <span className="num">{shortHex(lowerAddress(address))}</span>
            </button>
            {/* Hidden while the wallet is being switched to this network: the app changes first, the wallet a moment later. */}
            {walletChainId !== chainId && !switching && <span className="tag tag-danger wrong-network-badge">{tr('Wrong network')}</span>}
            {menu.open && (
              <div className="popover" role="menu">
                <div className="popover-address">
                  <span className="mono break">{lowerAddress(address)}</span>
                  <CopyButton value={lowerAddress(address)} label={tr('Copy address')} />
                </div>
                {walletChainId !== chainId && (
                  <button className="btn btn-soft" onClick={() => switchChain({ chainId })}>{tr('Switch wallet to this network')}</button>
                )}
                {switchError && <div className="field-error">{switchError.message.split('\n')[0]}</div>}
                <a className="btn btn-outline" href={addressHref(address, chainId)} onClick={() => menu.setOpen(false)}>{tr('View address page')}</a>
                {explorer && (
                  <a className="btn btn-outline" href={`${explorer}/address/${lowerAddress(address)}`} target="_blank" rel="noreferrer" onClick={() => menu.setOpen(false)}>{tr('View on explorer')}</a>
                )}
                <button className="btn" onClick={() => { disconnect(); menu.setOpen(false) }}>{tr('Disconnect')}</button>
              </div>
            )}
          </div>
        ) : (
          <button className="btn btn-soft" onClick={onConnect}>{tr('Connect')}</button>
        )}
    </div>
  )
}
