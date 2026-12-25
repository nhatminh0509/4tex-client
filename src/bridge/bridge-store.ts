import { useSyncExternalStore } from 'react'
import type { PublicClient } from 'viem'
import { getConnection, getPublicClient, watchConnection } from 'wagmi/actions'
import { config } from '../wagmi'
import { V4_BY_ID, V4_CHAINS } from '../v4/chains'
import { reviewRequestsNow } from '../lib/bridge-review'
import { decodeManual } from '../explorer/manual-decode'
import type { ForwardWallet } from './forward'
import {
  createImpersonatedWallet, getImpersonatedAddress, recordSimulation, subscribeImpersonation, type ImpersonationDeps,
} from './impersonation'
import { createBridgeSessions, type BridgeSessions, type BridgeSnapshot } from './sessions'
import { simulateBatch } from './simulate-batch'
import { createWalletKit, type WalletMetadata } from './walletkit'

// One bridge per page, started on demand by the bridge page. It answers for the wallet connected in this app,
// or, while an address is impersonated, for that address on the network selected in the app.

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

/** The RPC client of a network this app knows. */
export function rpcClient(chainId: number): PublicClient {
  const client = getPublicClient(config, { chainId })
  if (!client) throw new Error(`No RPC for chain ${chainId}.`)
  return client as PublicClient
}

const impersonationDeps: ImpersonationDeps = {
  client: rpcClient,
  simulateBatch: (chainId, from, txs) => simulateBatch(rpcClient(chainId), from, txs),
  nameCall: async (chainId, data) => (await decodeManual({ kind: 'calldata', data }, { chainId }))?.signature,
  nativeSymbol: (chainId) => V4_BY_ID.get(chainId)?.chain.nativeCurrency.symbol,
  record: recordSimulation,
}

// The network selected in the app; an impersonated address answers on it.
let appChainId: number | undefined

/** The wallet a request goes to: the impersonated address when there is one, else the connected wallet. */
export async function currentWallet(): Promise<ForwardWallet> {
  const impersonated = getImpersonatedAddress()
  if (impersonated) return appChainId ? createImpersonatedWallet(impersonated, appChainId, impersonationDeps) : {}
  return connectedWallet()
}

/** The account and chain the dapps should see now. */
export function currentIdentity(): { address?: string; chainId?: number } {
  const impersonated = getImpersonatedAddress()
  if (impersonated) return { address: impersonated, chainId: appChainId }
  const { address, chainId } = getConnection(config)
  return { address, chainId }
}

let status: BridgeStatus = { state: 'idle' }
const listeners = new Set<() => void>()
const setStatus = (next: BridgeStatus) => {
  status = next
  listeners.forEach((l) => l())
}

/** Tells the connected dapps about the account and chain they should see now. */
const resync = () => {
  if (status.state === 'ready') void status.bridge.syncWallet(currentIdentity())
}

/** The network selected in the app, which an impersonated address answers on. */
export function setBridgeChain(chainId: number) {
  if (appChainId === chainId) return
  appChainId = chainId
  if (getImpersonatedAddress()) resync()
}

/** Starts the bridge once; a failed start can be retried. */
export function startBridge(metadata: WalletMetadata) {
  if (status.state === 'starting' || status.state === 'ready') return
  setStatus({ state: 'starting' })
  createWalletKit(metadata).then(
    (kit) => {
      const bridge = createBridgeSessions(kit, SUPPORTED_CHAIN_IDS, currentWallet, reviewRequestsNow)
      setStatus({ state: 'ready', bridge })
      // Sessions restored from an earlier visit may carry an account the dapps should no longer see.
      resync()
      watchConnection(config, { onChange: () => { if (!getImpersonatedAddress()) resync() } })
      subscribeImpersonation(resync)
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
