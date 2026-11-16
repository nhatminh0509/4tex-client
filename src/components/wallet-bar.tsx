import { useState } from 'react'
import { useAccount, useConnect, useDisconnect, useSwitchChain } from 'wagmi'
import { V4_CHAINS } from '../v4/chains'
import { wcProjectId } from '../wagmi'
import { lowerAddress } from '../lib/address-case'
import { CopyButton, Icon, Modal, shortHex, useDismissable } from './ui'
import { SettingsMenu } from './settings-menu'

export function useConnectModal() {
  const [open, setOpen] = useState(false)
  return { open, show: () => setOpen(true), hide: () => setOpen(false) }
}

export function ConnectModal({ chainId, onClose }: { chainId: number; onClose: () => void }) {
  const { connectors, connect, isPending, error } = useConnect()
  return (
    <Modal title="Connect a wallet" onClose={onClose}>
      {connectors.map((c) => (
        <button
          key={c.uid}
          className="wallet-option"
          disabled={isPending}
          onClick={() => connect({ connector: c, chainId }, { onSuccess: onClose })}
        >
          {c.type === 'walletConnect' ? <Icon.qr /> : <Icon.wallet />}
          <span style={{ flex: 1 }}>{c.name}</span>
          {isPending && <span className="spinner" aria-label="Connecting" />}
        </button>
      ))}
      {!wcProjectId && <div className="notice notice-info">WalletConnect is off: set VITE_WC_PROJECT_ID in .env.</div>}
      {error && <div className="notice notice-danger">{error.message.split('\n')[0]}</div>}
    </Modal>
  )
}

/** The network selector and the wallet button (connect, address menu, switch network, disconnect). */
export function WalletControls({ chainId, onChainChange, onConnect }: { chainId: number; onChainChange: (id: number) => void; onConnect: () => void }) {
  const { address, isConnected, chainId: walletChainId } = useAccount()
  const { disconnect } = useDisconnect()
  const { switchChain, error: switchError } = useSwitchChain()
  const menu = useDismissable<HTMLDivElement>()

  const selectChain = (id: number) => {
    onChainChange(id)
    if (isConnected && walletChainId !== id) switchChain({ chainId: id })
  }

  return (
    <div className="topbar-actions">
        <label className="sr-only" htmlFor="chain">Network</label>
        <select id="chain" className="input chain-select" value={chainId} onChange={(e) => selectChain(Number(e.target.value))}>
          {V4_CHAINS.map(({ chain }) => <option key={chain.id} value={chain.id}>{chain.name}</option>)}
        </select>
        <SettingsMenu chainId={chainId} />
        {isConnected && address ? (
          <div className="popover-anchor" ref={menu.ref}>
            <button className="btn btn-outline" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>
              {walletChainId !== chainId && <span className="tag tag-danger">Wrong network</span>}
              <span className="num">{shortHex(lowerAddress(address))}</span>
            </button>
            {menu.open && (
              <div className="popover" role="menu">
                <div className="popover-address">
                  <span className="mono break">{lowerAddress(address)}</span>
                  <CopyButton value={lowerAddress(address)} label="Copy address" />
                </div>
                {walletChainId !== chainId && (
                  <button className="btn btn-soft" onClick={() => switchChain({ chainId })}>Switch wallet to this network</button>
                )}
                {switchError && <div className="field-error">{switchError.message.split('\n')[0]}</div>}
                <button className="btn" onClick={() => { disconnect(); menu.setOpen(false) }}>Disconnect</button>
              </div>
            )}
          </div>
        ) : (
          <button className="btn btn-soft" onClick={onConnect}>Connect</button>
        )}
    </div>
  )
}
