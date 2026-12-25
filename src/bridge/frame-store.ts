import { useSyncExternalStore } from 'react'
import type { Hex } from 'viem'
import { V4_BY_ID } from '../v4/chains'
import { reviewRequestsNow } from '../lib/bridge-review'
import { currentIdentity, currentWallet, rpcClient } from './bridge-store'
import { createSafeAppHost, type FrameSnapshot } from './safe-app'

// The host of the dapp opened in the bridge page's iframe. It answers for the same account as the WalletConnect
// bridge: the wallet connected in this app, or the impersonated address.

/** Waits until a transaction is mined and succeeded. One the user cancelled or replaced in the wallet did not happen. */
async function confirm(chainId: number, hash: Hex): Promise<void> {
  let replaced: string | undefined
  const receipt = await rpcClient(chainId).waitForTransactionReceipt({
    hash,
    onReplaced: ({ reason }) => { if (reason !== 'repriced') replaced = reason },
  })
  if (replaced) throw new Error(`${hash} was ${replaced} in the wallet.`)
  if (receipt.status !== 'success') throw new Error(`${hash} reverted.`)
}

export const frameHost = createSafeAppHost({
  identity: currentIdentity,
  getWallet: currentWallet,
  reviewRequests: reviewRequestsNow,
  chain: (chainId) => V4_BY_ID.get(chainId)?.chain,
  rpc: (chainId, method, params) => rpcClient(chainId).request({ method, params } as never),
  confirm,
  appOrigin: typeof window === 'undefined' ? '' : window.location.origin,
})

export function useFrameSnapshot(): FrameSnapshot {
  return useSyncExternalStore(frameHost.subscribe, frameHost.getSnapshot)
}
