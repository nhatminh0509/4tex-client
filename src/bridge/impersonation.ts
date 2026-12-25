import { useSyncExternalStore } from 'react'
import { getAddress, isAddress, isHex, type Address, type Hex } from 'viem'
import { describeRequest, type RequestDescription } from './describe'
import type { ForwardWallet } from './forward'
import { simulateTransaction, type DappTransaction, type SimClient, type SimulationOutcome } from './simulate'

// Impersonation: the bridge shows dapps any address as its connected account, like impersonator.xyz. It holds no
// key for it, so it never signs or sends: a transaction is simulated with eth_call from that address and its
// outcome shown in the bridge, and a signature request is shown and refused. The dapp is told either way.

// ----- The impersonated address, remembered in this browser -----

const STORAGE_KEY = 'bridge-impersonate'
const addressListeners = new Set<() => void>()

function loadAddress(): Address | undefined {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved && isAddress(saved) ? getAddress(saved) : undefined
  } catch {
    return undefined
  }
}

let impersonated: Address | undefined = loadAddress()

/** The address the bridge impersonates, or undefined when it forwards to the connected wallet. */
export const getImpersonatedAddress = () => impersonated

export function setImpersonatedAddress(address: Address | undefined): void {
  impersonated = address ? getAddress(address) : undefined
  try {
    if (impersonated) localStorage.setItem(STORAGE_KEY, impersonated)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage can be unavailable; the choice then lasts only this page load.
  }
  addressListeners.forEach((l) => l())
}

export function subscribeImpersonation(listener: () => void): () => void {
  addressListeners.add(listener)
  return () => { addressListeners.delete(listener) }
}

export function useImpersonatedAddress(): Address | undefined {
  return useSyncExternalStore(subscribeImpersonation, getImpersonatedAddress)
}

// ----- What happened to the requests made while impersonating -----

export type SimulationEntry = {
  id: number
  /** When it happened, in milliseconds. */
  at: number
  address: Address
  chainId: number
  method: string
  description: RequestDescription
  /** The called function, when the calldata could be named. */
  functionName?: string
  /** Its place in the batch the dapp sent it in. */
  step?: { index: number; total: number }
  outcome: SimulationOutcome | { status: 'signature-refused' }
}

const MAX_ENTRIES = 50
let entries: SimulationEntry[] = []
let nextId = 1
const entryListeners = new Set<() => void>()

export function recordSimulation(entry: Omit<SimulationEntry, 'id' | 'at'>): void {
  entries = [{ ...entry, id: nextId++, at: Date.now() }, ...entries].slice(0, MAX_ENTRIES)
  entryListeners.forEach((l) => l())
}

export function clearSimulations(): void {
  entries = []
  entryListeners.forEach((l) => l())
}

export function useSimulations(): SimulationEntry[] {
  return useSyncExternalStore((l) => { entryListeners.add(l); return () => { entryListeners.delete(l) } }, () => entries)
}

// ----- The wallet the bridge forwards to while impersonating -----

export type ImpersonationDeps = {
  /** An RPC client for the chain, to simulate on. */
  client: (chainId: number) => SimClient
  /** Simulates transactions one on top of the other, with one outcome each. */
  simulateBatch: (chainId: number, from: Address, txs: DappTransaction[]) => Promise<SimulationOutcome[]>
  /** Names the function a calldata calls, when it can. */
  nameCall?: (chainId: number, data: Hex) => Promise<string | undefined>
  nativeSymbol?: (chainId: number) => string | undefined
  record: (entry: Omit<SimulationEntry, 'id' | 'at'>) => void
}

const calldataOf = (tx: DappTransaction): Hex | undefined =>
  typeof tx.data === 'string' && isHex(tx.data) && tx.data.length >= 10 ? tx.data : undefined

const rejected = (message: string) => Object.assign(new Error(message), { code: 4001 })

/**
 * A wallet that answers as `address` on `chainId`. Requests reach it only after the bridge's own checks (session,
 * method, chain, signer), so it sees only signatures and transactions for this address.
 */
export function createImpersonatedWallet(address: Address, chainId: number, deps: ImpersonationDeps): ForwardWallet {
  const nameOf = async (tx: DappTransaction) => {
    const data = calldataOf(tx)
    return data && deps.nameCall ? deps.nameCall(chainId, data).catch(() => undefined) : undefined
  }
  const notSent = (result: string) =>
    rejected(`Simulated only, not sent: ${result}. The bridge is impersonating this address and cannot send for it.`)
  return {
    address,
    chainId,
    batch: async (list) => {
      const txs = list.map((tx) => (tx ?? {}) as DappTransaction)
      const [outcomes, names] = await Promise.all([deps.simulateBatch(chainId, address, txs), Promise.all(txs.map(nameOf))])
      // The log shows the newest entry first, so the last transaction goes in first and the batch reads in order.
      for (let index = txs.length - 1; index >= 0; index--) {
        deps.record({
          address, chainId, method: 'eth_sendTransaction',
          description: describeRequest('eth_sendTransaction', [txs[index]], deps.nativeSymbol?.(chainId)),
          functionName: names[index], step: { index, total: txs.length }, outcome: outcomes[index],
        })
      }
      const failedAt = outcomes.findIndex((o) => o.status !== 'success')
      const failure = outcomes[failedAt]
      throw notSent(failure && failure.status !== 'success'
        ? `transaction ${failedAt + 1} of ${txs.length} would fail: ${failure.reason}`
        : `all ${txs.length} transactions would succeed`)
    },
    request: async ({ method, params }) => {
      const description = describeRequest(method, params, deps.nativeSymbol?.(chainId))
      if (method === 'eth_sendTransaction') {
        const tx = ((Array.isArray(params) ? params[0] : undefined) ?? {}) as DappTransaction
        const [outcome, functionName] = await Promise.all([simulateTransaction(deps.client(chainId), address, tx), nameOf(tx)])
        deps.record({ address, chainId, method, description, functionName, outcome })
        throw notSent(outcome.status === 'success' ? 'it would succeed' : `it would fail: ${outcome.reason}`)
      }
      deps.record({ address, chainId, method, description, outcome: { status: 'signature-refused' } })
      throw rejected('The bridge is impersonating this address and cannot sign for it.')
    },
  }
}
