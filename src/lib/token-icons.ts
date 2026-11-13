import { getAddress, zeroAddress, type Address } from 'viem'

// Public icon repositories, tried in order; the avatar falls back to initials when none has the token.
const TRUST_WALLET = 'https://raw.githubusercontent.com/trustwallet/assets/master/blockchains'
const SMOLDAPP = 'https://raw.githubusercontent.com/SmolDapp/tokenAssets/main'

// Trust Wallet folder per chain id. Only folders confirmed to exist (2026-11-13); other chains use SmolDapp.
const TRUST_WALLET_SLUG: Record<number, string> = {
  1: 'ethereum',
  10: 'optimism',
  56: 'smartchain',
  137: 'polygon',
  143: 'monad',
  4326: 'megaeth',
  8453: 'base',
  42161: 'arbitrum',
  42220: 'celo',
  43114: 'avalanchec',
  11155111: 'sepolia',
}

/** Candidate logo URLs for a pool currency, best first. Native currency is address zero. */
export function tokenIconUrls(chainId: number, address: Address, nativeSymbol: string): string[] {
  if (address.toLowerCase() === zeroAddress) {
    // ETH on any L2 uses the Ether logo, not the chain's own logo.
    if (nativeSymbol === 'ETH') return [`${TRUST_WALLET}/ethereum/info/logo.png`]
    const slug = TRUST_WALLET_SLUG[chainId]
    return [
      ...(slug ? [`${TRUST_WALLET}/${slug}/info/logo.png`] : []),
      `${SMOLDAPP}/chains/${chainId}/logo-128.png`,
    ]
  }
  const slug = TRUST_WALLET_SLUG[chainId]
  return [
    // Trust Wallet folders use checksummed addresses, SmolDapp uses lowercase.
    ...(slug ? [`${TRUST_WALLET}/${slug}/assets/${getAddress(address)}/logo.png`] : []),
    `${SMOLDAPP}/tokens/${chainId}/${address.toLowerCase()}/logo-128.png`,
  ]
}

// URLs that already failed in this session, so other avatars skip them without another request.
const failed = new Set<string>()
export const markIconFailed = (url: string) => failed.add(url)
export const usableIconUrls = (urls: string[]) => urls.filter((u) => !failed.has(u))
