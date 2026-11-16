import { createConfig, type Transport } from 'wagmi'
import { metaMask, walletConnect } from 'wagmi/connectors'
import type { Chain } from 'viem'
import { V4_CHAINS } from './v4/chains'
import { APP_NAME } from './tools'
import { effectiveRpcUrls } from './lib/rpc-config'
import { dynamicFallback } from './lib/rpc-transport'

export const wcProjectId: string = import.meta.env.VITE_WC_PROJECT_ID ?? ''

const chains = V4_CHAINS.map((c) => c.chain) as [Chain, ...Chain[]]

// Every request goes through the RPC list of its network (see lib/rpc-config.ts), read on each request so a
// change on the RPC page applies at once.
const transports: Record<number, Transport> = Object.fromEntries(
  chains.map((c) => [c.id, dynamicFallback(() => effectiveRpcUrls(c.id))]),
)

export const config = createConfig({
  chains,
  transports,
  connectors: [
    metaMask({ dapp: { name: APP_NAME, url: typeof window === 'undefined' ? '' : window.location.origin } }),
    ...(wcProjectId ? [walletConnect({ projectId: wcProjectId, showQrModal: true })] : []),
  ],
})

declare module 'wagmi' {
  interface Register {
    config: typeof config
  }
}
