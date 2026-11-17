// Which WalletConnect sessions the bridge can accept, and the namespaces it answers a proposal with.
//
// The bridge forwards requests to the wallet connected in this app; it only offers the methods it forwards,
// on the networks this app knows. A dapp that requires anything else is refused before the user is asked.

/** The JSON-RPC methods the bridge forwards to the connected wallet. */
export const BRIDGE_METHODS = [
  'eth_accounts',
  'eth_requestAccounts',
  'eth_chainId',
  'personal_sign',
  'eth_signTypedData_v4',
  'eth_sendTransaction',
] as const

/** The events the bridge may emit to a dapp. */
export const BRIDGE_EVENTS = ['accountsChanged', 'chainChanged'] as const

/** One namespace as a dapp asks for it. A key like `eip155:1` names its chain in the key instead of `chains`. */
export type RequestedNamespace = { chains?: string[]; methods?: string[]; events?: string[] }

export type ProposalNamespaces = {
  requiredNamespaces?: Record<string, RequestedNamespace>
  optionalNamespaces?: Record<string, RequestedNamespace>
}

export type ProposalCheck = { ok: true; chainIds: number[] } | { ok: false; reason: string }

export type ApprovedNamespaces = Record<'eip155', { chains: string[]; methods: string[]; events: string[]; accounts: string[] }>

const EIP155 = 'eip155'

/** The CAIP-2 chains a set of namespaces asks for, e.g. `eip155:8453`; non-EVM namespaces are ignored. */
function eip155Chains(namespaces: Record<string, RequestedNamespace> = {}): string[] {
  return Object.entries(namespaces).flatMap(([key, ns]) => {
    if (key === EIP155) return ns.chains ?? []
    if (key.startsWith(`${EIP155}:`)) return [key]
    return []
  })
}

const chainIdOf = (caip2: string): number | undefined => {
  const [namespace, reference] = caip2.split(':')
  const id = Number(reference)
  return namespace === EIP155 && Number.isInteger(id) && id > 0 ? id : undefined
}

/**
 * Whether the bridge can accept a proposal: every required namespace is EVM, every required chain is one this app
 * supports, and every required method is one the bridge forwards. Answers the chains to approve: the requested
 * ones (required and optional) that this app supports.
 */
export function checkProposal(proposal: ProposalNamespaces, supportedChainIds: readonly number[]): ProposalCheck {
  const required = proposal.requiredNamespaces ?? {}
  const foreign = Object.keys(required).filter((key) => key !== EIP155 && !key.startsWith(`${EIP155}:`))
  if (foreign.length > 0) return { ok: false, reason: `The dapp requires networks this bridge does not support: ${foreign.join(', ')}.` }

  const supported = new Set(supportedChainIds)
  const unsupportedChains = eip155Chains(required).filter((c) => !supported.has(chainIdOf(c) ?? -1))
  if (unsupportedChains.length > 0) return { ok: false, reason: `The dapp requires chains this app does not support: ${unsupportedChains.join(', ')}.` }

  const forwarded = new Set<string>(BRIDGE_METHODS)
  const unsupportedMethods = [...new Set(Object.values(required).flatMap((ns) => ns.methods ?? []))].filter((m) => !forwarded.has(m))
  if (unsupportedMethods.length > 0) return { ok: false, reason: `The dapp requires methods the bridge does not forward: ${unsupportedMethods.join(', ')}.` }

  const requested = [...eip155Chains(required), ...eip155Chains(proposal.optionalNamespaces)]
  const chainIds = [...new Set(requested.map(chainIdOf).filter((id): id is number => id !== undefined && supported.has(id)))]
  if (chainIds.length === 0) return { ok: false, reason: 'The dapp does not ask for any chain this app supports.' }
  return { ok: true, chainIds }
}

/** The namespaces that approve a session: the bridge's methods and events, with the wallet's address on each chain. */
export function buildNamespaces(chainIds: readonly number[], address: string): ApprovedNamespaces {
  const chains = chainIds.map((id) => `${EIP155}:${id}`)
  return {
    eip155: {
      chains,
      methods: [...BRIDGE_METHODS],
      events: [...BRIDGE_EVENTS],
      accounts: chains.map((c) => `${c}:${address}`),
    },
  }
}
