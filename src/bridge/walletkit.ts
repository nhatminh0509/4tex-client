import { Core } from '@walletconnect/core'
import { WalletKit, type IWalletKit } from '@reown/walletkit'

// The WalletKit client that lets this app act as a wallet for another dapp. It holds no key: every request is
// forwarded to the wallet connected in this app.

/** A Reown project of its own, separate from `VITE_WC_PROJECT_ID` (the app connecting to a wallet). */
export const walletKitProjectId: string = import.meta.env.VITE_WALLETKIT_PROJECT_ID ?? ''

/** What the bridge tells a dapp about itself. Set by the user, never verified by anyone. */
export type WalletMetadata = { name: string; description: string; url: string; icons: string[] }

// Core instances with the same settings are shared on a page. A fixed prefix of its own keeps the bridge's
// pairings and sessions apart from the app's own WalletConnect connection. It must never change or be random:
// a new prefix starts with empty storage and loses every session.
const STORAGE_PREFIX = 'wc-bridge'

export async function createWalletKit(metadata: WalletMetadata): Promise<IWalletKit> {
  if (!walletKitProjectId) throw new Error('The bridge is off: set VITE_WALLETKIT_PROJECT_ID in .env.')
  const core = new Core({ projectId: walletKitProjectId, customStoragePrefix: STORAGE_PREFIX })
  return WalletKit.init({ core, metadata })
}
