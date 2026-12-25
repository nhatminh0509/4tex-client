import type { IWalletKit, WalletKitTypes } from '@reown/walletkit'
import { getSdkError } from '@walletconnect/utils'
import { forwardRequest, toRpcError, type EditedCalldata, type ForwardOutcome, type ForwardWallet, type ReviewDecision } from './forward'
import { buildNamespaces, checkProposal, type ProposalCheck } from './namespaces'

// The bridge's sessions with other dapps: pairing from a URI the user pastes, the proposals waiting for the
// user's decision, the sessions the user approved, and the requests those sessions send. Nothing is approved
// without the user: a proposal stays pending until `approve` or `reject` is called, even from a dapp approved
// before, and every request goes to the connected wallet, which asks the user again.

export type BridgeKit = Pick<IWalletKit,
  | 'on' | 'pair' | 'approveSession' | 'rejectSession' | 'disconnectSession' | 'getActiveSessions'
  | 'respondSessionRequest' | 'updateSession' | 'emitSessionEvent'>
type ActiveSession = ReturnType<IWalletKit['getActiveSessions']>[string]

/** A dapp asking for a session, as the user sees it before deciding. */
export type PendingProposal = {
  id: number
  /** Name, description, URL and icons are what the dapp says about itself; nothing verifies them. */
  name: string
  description: string
  url: string
  icons: string[]
  /** The origin WalletConnect's Verify service saw the proposal come from, and its verdict on it. */
  origin: string
  validation: string
  isScam: boolean
  requestedChains: string[]
  requestedMethods: string[]
  /** Whether the bridge can accept it, and on which chains. */
  check: ProposalCheck
}

/** An approved session with a dapp. */
export type BridgeSession = { topic: string; name: string; url: string; icons: string[]; chainIds: number[]; account?: string; expiry: number }

/** A request from a connected dapp waiting for the user's decision in the bridge, before it reaches the wallet. */
export type PendingRequest = {
  /** Unique across sessions: request ids are only unique within one dapp. */
  key: string
  topic: string
  dappName: string
  dappUrl: string
  method: string
  params: unknown
  chainId: string
}

export type BridgeSnapshot = { proposals: PendingProposal[]; sessions: BridgeSession[]; requests: PendingRequest[] }

/** A WalletConnect v2 pairing URI: `wc:<topic>@2?...&symKey=<key>`. */
export function isPairingUri(uri: string): boolean {
  const match = /^wc:([0-9a-f]{64})@2\?(.+)$/i.exec(uri.trim())
  return !!match && !!new URLSearchParams(match[2]).get('symKey')
}

function summarizeProposal(proposal: WalletKitTypes.SessionProposal, supportedChainIds: readonly number[]): PendingProposal {
  const { params, verifyContext } = proposal
  const meta = params.proposer.metadata
  const namespaces = [...Object.entries(params.requiredNamespaces ?? {}), ...Object.entries(params.optionalNamespaces ?? {})]
  return {
    id: proposal.id,
    name: meta.name,
    description: meta.description,
    url: meta.url,
    icons: meta.icons ?? [],
    origin: verifyContext?.verified?.origin ?? '',
    validation: verifyContext?.verified?.validation ?? 'UNKNOWN',
    isScam: verifyContext?.verified?.isScam === true,
    requestedChains: [...new Set(namespaces.flatMap(([key, ns]) => ns.chains ?? (key.includes(':') ? [key] : [])))],
    requestedMethods: [...new Set(namespaces.flatMap(([, ns]) => ns.methods ?? []))],
    check: checkProposal(params, supportedChainIds),
  }
}

function summarizeSession(session: ActiveSession): BridgeSession {
  const accounts = session.namespaces.eip155?.accounts ?? []
  const meta = session.peer.metadata
  return {
    topic: session.topic,
    name: meta.name,
    url: meta.url,
    icons: meta.icons ?? [],
    chainIds: [...new Set(accounts.map((a) => Number(a.split(':')[1])).filter(Number.isInteger))],
    account: accounts[0]?.split(':')[2],
    expiry: session.expiry,
  }
}

export type BridgeSessions = ReturnType<typeof createBridgeSessions>

/**
 * @param getWallet the wallet connected in this app at the moment it is asked.
 * @param reviewRequests whether a request that would reach the wallet waits for the user's decision in the bridge
 * first; read for each request, so a change applies to the next one.
 */
export function createBridgeSessions(
  kit: BridgeKit,
  supportedChainIds: readonly number[],
  getWallet: () => Promise<ForwardWallet>,
  reviewRequests: () => boolean = () => false,
) {
  const readSessions = () => Object.values(kit.getActiveSessions()).map(summarizeSession)
  let snapshot: BridgeSnapshot = { proposals: [], sessions: readSessions(), requests: [] }
  let walletChainId: number | undefined
  const listeners = new Set<() => void>()
  const update = (next: Partial<BridgeSnapshot>) => {
    snapshot = { ...snapshot, ...next }
    listeners.forEach((l) => l())
  }
  const refreshSessions = () => update({ sessions: readSessions() })
  const dropProposal = (id: number) => update({ proposals: snapshot.proposals.filter((p) => p.id !== id) })

  // The user's decision on each pending request, by its key.
  const decisions = new Map<string, (decision: ReviewDecision) => void>()
  const decide = (key: string, decision: ReviewDecision) => {
    const resolve = decisions.get(key)
    if (!resolve) return
    decisions.delete(key)
    update({ requests: snapshot.requests.filter((r) => r.key !== key) })
    resolve(decision)
  }
  /** A gone session can no longer be answered for: its pending requests are rejected. */
  const rejectPendingOf = (topic: string) => {
    snapshot.requests.filter((r) => r.topic === topic).forEach((r) => decide(r.key, { approved: false }))
  }

  kit.on('session_proposal', (proposal) => {
    update({ proposals: [...snapshot.proposals.filter((p) => p.id !== proposal.id), summarizeProposal(proposal, supportedChainIds)] })
  })
  kit.on('proposal_expire', ({ id }) => dropProposal(id))
  kit.on('session_delete', ({ topic }) => {
    rejectPendingOf(topic)
    refreshSessions()
  })

  /** Answers one request from a dapp: forwarded to the wallet, or refused, and the outcome sent back. */
  async function handleRequest(event: WalletKitTypes.SessionRequest) {
    const session = snapshot.sessions.find((s) => s.topic === event.topic)
    const { request, chainId } = event.params
    const pending: PendingRequest = {
      key: `${event.topic}:${event.id}`,
      topic: event.topic,
      dappName: session?.name ?? '',
      dappUrl: session?.url ?? '',
      method: request.method,
      params: request.params,
      chainId,
    }
    const review = reviewRequests()
      ? () => new Promise<ReviewDecision>((resolve) => {
          decisions.set(pending.key, resolve)
          update({ requests: [...snapshot.requests, pending] })
        })
      : undefined
    let outcome: ForwardOutcome
    try {
      outcome = await forwardRequest({ method: request.method, params: request.params, chainId }, session, getWallet, review)
    } catch (e) {
      outcome = { error: toRpcError(e) }
    }
    const response = 'error' in outcome
      ? { id: event.id, jsonrpc: '2.0', error: outcome.error }
      : { id: event.id, jsonrpc: '2.0', result: outcome.result }
    try {
      await kit.respondSessionRequest({ topic: event.topic, response })
    } catch {
      // The dapp may have gone in the meantime; there is no one left to answer.
    }
  }
  kit.on('session_request', (event) => { void handleRequest(event) })

  return {
    handleRequest,
    /** Lets a pending request go on to the wallet, which asks the user again, with the calldata the user changed if any. */
    approveRequest: (key: string, calldata?: EditedCalldata) => decide(key, { approved: true, calldata }),
    /** Answers a pending request with a rejection; the wallet never sees it. */
    rejectRequest: (key: string) => decide(key, { approved: false }),
    /**
     * Tells every session about a change of the connected wallet: a new account is given to the dapp (it was
     * approved with the old one), and a new chain is announced when the session covers it.
     */
    async syncWallet({ address, chainId }: { address?: string; chainId?: number }) {
      const chainChanged = chainId !== undefined && walletChainId !== undefined && chainId !== walletChainId
      if (chainId !== undefined) walletChainId = chainId
      for (const s of snapshot.sessions) {
        const eventChain = `eip155:${chainId !== undefined && s.chainIds.includes(chainId) ? chainId : s.chainIds[0]}`
        try {
          if (address && s.account && s.account.toLowerCase() !== address.toLowerCase()) {
            await kit.updateSession({ topic: s.topic, namespaces: buildNamespaces(s.chainIds, address) })
            await kit.emitSessionEvent({ topic: s.topic, event: { name: 'accountsChanged', data: [address] }, chainId: eventChain })
          }
          if (chainChanged && s.chainIds.includes(chainId)) {
            await kit.emitSessionEvent({ topic: s.topic, event: { name: 'chainChanged', data: chainId }, chainId: eventChain })
          }
        } catch {
          // One dapp failing to hear about the change must not keep the others from hearing it.
        }
      }
      refreshSessions()
    },
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    /** Pairs with the dapp that showed this URI; its proposal then arrives as a pending proposal. */
    async pair(uri: string) {
      if (!isPairingUri(uri)) throw new Error('Not a WalletConnect pairing URI: copy the "wc:..." link the dapp shows under its QR code.')
      await kit.pair({ uri: uri.trim() })
    },
    /** Approves a pending proposal with the wallet's address on the chains the bridge can serve. */
    async approve(id: number, address: string | undefined) {
      const proposal = snapshot.proposals.find((p) => p.id === id)
      if (!proposal) throw new Error('This request is no longer pending.')
      if (!proposal.check.ok) throw new Error(proposal.check.reason)
      if (!address) throw new Error('Connect a wallet in this app first: the dapp is given its address.')
      await kit.approveSession({ id, namespaces: buildNamespaces(proposal.check.chainIds, address) })
      dropProposal(id)
      refreshSessions()
    },
    async reject(id: number) {
      try {
        await kit.rejectSession({ id, reason: getSdkError('USER_REJECTED') })
      } finally {
        dropProposal(id)
      }
    },
    async disconnect(topic: string) {
      rejectPendingOf(topic)
      try {
        await kit.disconnectSession({ topic, reason: getSdkError('USER_DISCONNECTED') })
      } finally {
        refreshSessions()
      }
    },
  }
}
