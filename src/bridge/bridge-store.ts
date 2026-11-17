import { useSyncExternalStore } from 'react'
import { getConnection, watchConnection } from 'wagmi/actions'
import { config } from '../wagmi'
import { V4_CHAINS } from '../v4/chains'
import { reviewRequestsNow } from '../lib/bridge-review'
import type { ForwardWallet } from './forward'
import { createBridgeSessions, type BridgeSessions, type BridgeSnapshot } from './sessions'
import { createWalletKit, type WalletMetadata } from './walletkit'

// One bridge per page, started on demand by the bridge page, and tied to the wallet connected in this app.

export type BridgeStatus =
  | { state: 'idle' }
  | { state: 'starting' }
  | { state: 'ready'; bridge: BridgeSessions }
  | { state: 'error'; error: string }

const SUPPORTED_CHAIN_IDS = V4_CHAINS.map((c) => c.chain.id)

/** The wallet connected in this app right now, with its own provider: requests go to it unchanged. */
async function connectedWallet(): Promise<ForwardWallet> {
  const { address, chainId, connector, status } = getConnection(config)
  if (status !== 'connected' || !address || !connector) return {}
  const provider = (await connector.getProvider()) as { request(args: { method: string; params?: unknown }): Promise<unknown> }
  return { address, chainId, request: (args) => provider.request(args) }
}

let status: BridgeStatus = { state: 'idle' }
const listeners = new Set<() => void>()
const setStatus = (next: BridgeStatus) => {
  status = next
  listeners.forEach((l) => l())
}

/** Starts the bridge once; a failed start can be retried. */
export function startBridge(metadata: WalletMetadata) {
  if (status.state === 'starting' || status.state === 'ready') return
  setStatus({ state: 'starting' })
  createWalletKit(metadata).then(
    (kit) => {
      const bridge = createBridgeSessions(kit, SUPPORTED_CHAIN_IDS, connectedWallet, reviewRequestsNow)
      // Sessions restored from an earlier visit may carry an account the wallet no longer uses.
      const now = getConnection(config)
      void bridge.syncWallet({ address: now.address, chainId: now.chainId })
      watchConnection(config, { onChange: (c) => { void bridge.syncWallet({ address: c.address, chainId: c.chainId }) } })
      setStatus({ state: 'ready', bridge })
    },
    (e: unknown) => setStatus({ state: 'error', error: e instanceof Error ? e.message : String(e) }),
  )
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useBridgeStatus(): BridgeStatus {
  return useSyncExternalStore(subscribe, () => status)
}

const EMPTY: BridgeSnapshot = { proposals: [], sessions: [], requests: [] }
const noSubscribe = () => () => {}

/** The proposals and sessions of a started bridge, or none before it starts. */
export function useBridgeSnapshot(bridge: BridgeSessions | undefined): BridgeSnapshot {
  return useSyncExternalStore(bridge ? bridge.subscribe : noSubscribe, bridge ? bridge.getSnapshot : () => EMPTY)
}
