import { createConfig, http, type Transport } from 'wagmi'
import { metaMask, walletConnect } from 'wagmi/connectors'
import type { Chain } from 'viem'
import { V4_CHAINS } from './v4/chains'

export const wcProjectId: string = import.meta.env.VITE_WC_PROJECT_ID ?? ''

/** RPC override per chain from `VITE_RPC_<chainId>`; falls back to the chain's public RPC. */
export function rpcUrlFor(chainId: number): string | undefined {
  const value = (import.meta.env as Record<string, string | undefined>)[`VITE_RPC_${chainId}`]
  return value?.trim() || undefined
}

const chains = V4_CHAINS.map((c) => c.chain) as [Chain, ...Chain[]]

const transports: Record<number, Transport> = Object.fromEntries(
  chains.map((c) => [c.id, http(rpcUrlFor(c.id))]),
)

export const config = createConfig({
  chains,
  transports,
  connectors: [
    metaMask({ dapp: { name: 'v4 pool swap', url: typeof window === 'undefined' ? '' : window.location.origin } }),
    ...(wcProjectId ? [walletConnect({ projectId: wcProjectId, showQrModal: true })] : []),
  ],
})

declare module 'wagmi' {
  interface Register {
    config: typeof config
  }
}
