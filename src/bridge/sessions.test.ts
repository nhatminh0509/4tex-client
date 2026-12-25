import { describe, expect, it } from 'vitest'
import { getSdkError } from '@walletconnect/utils'
import type { ForwardWallet } from './forward'
import { createBridgeSessions, isPairingUri, type BridgeKit } from './sessions'

const ADDRESS = '0x00000000000000000000000000000000000000aa'
const OTHER = '0x00000000000000000000000000000000000000bb'
const URI = `wc:${'ab'.repeat(32)}@2?relay-protocol=irn&symKey=${'cd'.repeat(32)}&expiryTimestamp=1`
const noWallet = async (): Promise<ForwardWallet> => ({})

type Call = { method: string; args: unknown }

/** A WalletKit stand-in: records calls, lets a test emit events, and keeps approved sessions. */
function fakeKit() {
  const handlers = new Map<string, (arg: unknown) => void>()
  const calls: Call[] = []
  const active: Record<string, unknown> = {}
  let nextTopic = 1
  const kit = {
    on(event: string, handler: (arg: unknown) => void) { handlers.set(event, handler); return kit },
    async pair(args: unknown) { calls.push({ method: 'pair', args }) },
    async approveSession(args: { id: number; namespaces: { eip155: { accounts: string[] } } }) {
      calls.push({ method: 'approveSession', args })
      const topic = `topic-${nextTopic++}`
      active[topic] = {
        topic,
        expiry: 123,
        namespaces: args.namespaces,
        peer: { metadata: { name: 'Dapp', description: '', url: 'https://dapp.example', icons: [] } },
      }
      return active[topic]
    },
    async rejectSession(args: unknown) { calls.push({ method: 'rejectSession', args }) },
    async disconnectSession(args: { topic: string }) {
      calls.push({ method: 'disconnectSession', args })
      delete active[args.topic]
    },
    async respondSessionRequest(args: unknown) { calls.push({ method: 'respondSessionRequest', args }) },
    async updateSession(args: { topic: string; namespaces: unknown }) {
      calls.push({ method: 'updateSession', args })
      ;(active[args.topic] as { namespaces: unknown }).namespaces = args.namespaces
      return { acknowledged: async () => {} }
    },
    async emitSessionEvent(args: unknown) { calls.push({ method: 'emitSessionEvent', args }) },
    getActiveSessions: () => active,
  }
  const emit = (event: string, arg: unknown) => handlers.get(event)?.(arg)
  return { kit: kit as unknown as BridgeKit, emit, calls }
}

const proposal = (id: number, required: object, optional: object = {}) => ({
  id,
  params: {
    id,
    expiryTimestamp: 0,
    relays: [],
    proposer: { publicKey: 'pk', metadata: { name: 'Dapp', description: 'A dapp', url: 'https://dapp.example', icons: ['https://dapp.example/i.png'] } },
    requiredNamespaces: required,
    optionalNamespaces: optional,
    pairingTopic: 'pairing',
  },
  verifyContext: { verified: { origin: 'https://dapp.example', validation: 'VALID', verifyUrl: '' } },
})

const evmProposal = (id: number) => proposal(id, { eip155: { chains: ['eip155:8453'], methods: ['personal_sign'], events: [] } })

describe('isPairingUri', () => {
  it('accepts a WalletConnect v2 URI and nothing else', () => {
    expect(isPairingUri(URI)).toBe(true)
    expect(isPairingUri(`  ${URI}  `)).toBe(true)
    expect(isPairingUri(URI.replace('@2', '@1'))).toBe(false)
    expect(isPairingUri(URI.replace(/symKey=[^&]+/, ''))).toBe(false)
    expect(isPairingUri('https://dapp.example')).toBe(false)
  })
})

describe('bridge sessions', () => {
  it('pairs only from a valid URI', async () => {
    const { kit, calls } = fakeKit()
    const bridge = createBridgeSessions(kit, [8453], noWallet)
    await expect(bridge.pair('wc:nope')).rejects.toThrow('Not a WalletConnect pairing URI')
    expect(calls).toEqual([])
    await bridge.pair(` ${URI} `)
    expect(calls).toEqual([{ method: 'pair', args: { uri: URI } }])
  })

  it('keeps a proposal pending, with what the dapp says and where it came from, until the user decides', () => {
    const { kit, emit, calls } = fakeKit()
    const bridge = createBridgeSessions(kit, [8453], noWallet)
    emit('session_proposal', evmProposal(1))
    expect(calls).toEqual([])
    expect(bridge.getSnapshot().proposals).toEqual([expect.objectContaining({
      id: 1,
      name: 'Dapp',
      url: 'https://dapp.example',
      origin: 'https://dapp.example',
      validation: 'VALID',
      isScam: false,
      requestedChains: ['eip155:8453'],
      requestedMethods: ['personal_sign'],
      check: { ok: true, chainIds: [8453] },
    })])
  })

  it('approves with the wallet address and lists the new session', async () => {
    const { kit, emit, calls } = fakeKit()
    const bridge = createBridgeSessions(kit, [8453], noWallet)
    emit('session_proposal', evmProposal(1))
    await bridge.approve(1, ADDRESS)
    expect(calls[0]).toMatchObject({ method: 'approveSession', args: { id: 1, namespaces: { eip155: { accounts: [`eip155:8453:${ADDRESS}`] } } } })
    expect(bridge.getSnapshot().proposals).toEqual([])
    expect(bridge.getSnapshot().sessions).toEqual([expect.objectContaining({ name: 'Dapp', chainIds: [8453], account: ADDRESS })])
  })

  it('does not approve without a connected wallet, or a proposal the bridge cannot serve', async () => {
    const { kit, emit, calls } = fakeKit()
    const bridge = createBridgeSessions(kit, [8453], noWallet)
    emit('session_proposal', evmProposal(1))
    await expect(bridge.approve(1, undefined)).rejects.toThrow('Connect a wallet')
    emit('session_proposal', proposal(2, { eip155: { chains: ['eip155:10'], methods: [] } }))
    await expect(bridge.approve(2, ADDRESS)).rejects.toThrow('eip155:10')
    await expect(bridge.approve(3, ADDRESS)).rejects.toThrow('no longer pending')
    expect(calls).toEqual([])
    expect(bridge.getSnapshot().proposals.map((p) => p.id)).toEqual([1, 2])
  })

  it('never approves a later proposal on its own, even from a dapp approved before', async () => {
    const { kit, emit, calls } = fakeKit()
    const bridge = createBridgeSessions(kit, [8453], noWallet)
    emit('session_proposal', evmProposal(1))
    await bridge.approve(1, ADDRESS)
    emit('session_proposal', evmProposal(2))
    expect(calls.filter((c) => c.method === 'approveSession')).toHaveLength(1)
    expect(bridge.getSnapshot().proposals.map((p) => p.id)).toEqual([2])
  })

  it('rejects with the user-rejected error and drops the proposal', async () => {
    const { kit, emit, calls } = fakeKit()
    const bridge = createBridgeSessions(kit, [8453], noWallet)
    emit('session_proposal', evmProposal(1))
    await bridge.reject(1)
    expect(calls).toEqual([{ method: 'rejectSession', args: { id: 1, reason: getSdkError('USER_REJECTED') } }])
    expect(bridge.getSnapshot().proposals).toEqual([])
  })

  it('drops a proposal that expires', () => {
    const { kit, emit } = fakeKit()
    const bridge = createBridgeSessions(kit, [8453], noWallet)
    emit('session_proposal', evmProposal(1))
    emit('proposal_expire', { id: 1 })
    expect(bridge.getSnapshot().proposals).toEqual([])
  })

  it('disconnects a session, and follows one the dapp ends', async () => {
    const { kit, emit, calls } = fakeKit()
    const bridge = createBridgeSessions(kit, [8453], noWallet)
    emit('session_proposal', evmProposal(1))
    await bridge.approve(1, ADDRESS)
    const [session] = bridge.getSnapshot().sessions
    await bridge.disconnect(session.topic)
    expect(calls.at(-1)).toEqual({ method: 'disconnectSession', args: { topic: session.topic, reason: getSdkError('USER_DISCONNECTED') } })
    expect(bridge.getSnapshot().sessions).toEqual([])

    emit('session_proposal', evmProposal(2))
    await bridge.approve(2, ADDRESS)
    expect(bridge.getSnapshot().sessions).toHaveLength(1)
    const ended = bridge.getSnapshot().sessions[0].topic
    await kit.disconnectSession({ topic: ended, reason: getSdkError('USER_DISCONNECTED') })
    emit('session_delete', { id: 0, topic: ended })
    expect(bridge.getSnapshot().sessions).toEqual([])
  })

  it('tells subscribers when proposals or sessions change', () => {
    const { kit, emit } = fakeKit()
    const bridge = createBridgeSessions(kit, [8453], noWallet)
    let changes = 0
    const unsubscribe = bridge.subscribe(() => { changes++ })
    emit('session_proposal', evmProposal(1))
    unsubscribe()
    emit('proposal_expire', { id: 1 })
    expect(changes).toBe(1)
  })
})

/** A connected wallet stand-in that records what reaches it. */
function fakeWallet(answer: (args: { method: string; params?: unknown }) => Promise<unknown>, chainId = 8453) {
  const received: { method: string; params?: unknown }[] = []
  const wallet: ForwardWallet = {
    address: ADDRESS,
    chainId,
    request: (args) => { received.push(args); return answer(args) },
  }
  return { getWallet: async () => wallet, received }
}

const sessionRequest = (topic: string, method: string, params: unknown, chainId = 'eip155:8453') => ({
  id: 7,
  topic,
  params: { request: { method, params }, chainId },
  verifyContext: { verified: { origin: 'https://dapp.example', validation: 'VALID', verifyUrl: '' } },
})

async function approvedBridge(getWallet: () => Promise<ForwardWallet> = noWallet) {
  const fake = fakeKit()
  const bridge = createBridgeSessions(fake.kit, [1, 8453], getWallet)
  fake.emit('session_proposal', proposal(1, { eip155: { chains: ['eip155:8453', 'eip155:1'], methods: ['personal_sign'], events: [] } }))
  await bridge.approve(1, ADDRESS)
  fake.calls.length = 0
  return { ...fake, bridge, topic: bridge.getSnapshot().sessions[0].topic }
}

describe('bridge requests', () => {
  it('forwards a request to the connected wallet unchanged and returns its answer', async () => {
    const wallet = fakeWallet(async () => '0xsignature')
    const { bridge, calls, topic } = await approvedBridge(wallet.getWallet)
    await bridge.handleRequest(sessionRequest(topic, 'personal_sign', ['0xdead', ADDRESS]) as never)
    expect(wallet.received).toEqual([{ method: 'personal_sign', params: ['0xdead', ADDRESS] }])
    expect(calls).toEqual([{ method: 'respondSessionRequest', args: { topic, response: { id: 7, jsonrpc: '2.0', result: '0xsignature' } } }])
  })

  it('answers through the session_request event as well', async () => {
    const wallet = fakeWallet(async () => '0xhash')
    const { emit, calls, topic } = await approvedBridge(wallet.getWallet)
    emit('session_request', sessionRequest(topic, 'eth_sendTransaction', [{ from: ADDRESS, to: OTHER, value: '0x1' }]))
    await new Promise((r) => setTimeout(r, 0))
    expect(calls).toEqual([{ method: 'respondSessionRequest', args: { topic, response: { id: 7, jsonrpc: '2.0', result: '0xhash' } } }])
  })

  it('passes the wallet refusal back to the dapp with its own code', async () => {
    const wallet = fakeWallet(async () => { throw Object.assign(new Error('User rejected the request.'), { code: 4001 }) })
    const { bridge, calls, topic } = await approvedBridge(wallet.getWallet)
    await bridge.handleRequest(sessionRequest(topic, 'personal_sign', ['0xdead', ADDRESS]) as never)
    expect(calls[0]).toMatchObject({ args: { response: { id: 7, error: { code: 4001, message: 'User rejected the request.' } } } })
  })

  it('refuses requests on a disconnected session without reaching the wallet', async () => {
    const wallet = fakeWallet(async () => '0xsignature')
    const { bridge, calls, topic } = await approvedBridge(wallet.getWallet)
    await bridge.disconnect(topic)
    calls.length = 0
    await bridge.handleRequest(sessionRequest(topic, 'personal_sign', ['0xdead', ADDRESS]) as never)
    expect(wallet.received).toEqual([])
    expect(calls[0]).toMatchObject({ args: { response: { error: { code: 4100 } } } })
  })

  it('answers with an error when the wallet cannot be reached', async () => {
    const { bridge, calls, topic } = await approvedBridge(async () => { throw new Error('provider gone') })
    await bridge.handleRequest(sessionRequest(topic, 'personal_sign', ['0xdead', ADDRESS]) as never)
    expect(calls[0]).toMatchObject({ args: { response: { error: { code: -32603, message: 'provider gone' } } } })
  })
})

describe('syncWallet', () => {
  it('gives every session the new account when the wallet switches accounts', async () => {
    const { bridge, calls, topic } = await approvedBridge()
    await bridge.syncWallet({ address: OTHER, chainId: 8453 })
    expect(calls).toEqual([
      { method: 'updateSession', args: { topic, namespaces: expect.objectContaining({ eip155: expect.objectContaining({ accounts: [`eip155:8453:${OTHER}`, `eip155:1:${OTHER}`] }) }) } },
      { method: 'emitSessionEvent', args: { topic, event: { name: 'accountsChanged', data: [OTHER] }, chainId: 'eip155:8453' } },
    ])
    expect(bridge.getSnapshot().sessions[0].account).toBe(OTHER)
  })

  it('announces a new chain the session covers, and stays quiet when nothing changed', async () => {
    const { bridge, calls, topic } = await approvedBridge()
    await bridge.syncWallet({ address: ADDRESS, chainId: 8453 })
    expect(calls).toEqual([])
    await bridge.syncWallet({ address: ADDRESS, chainId: 1 })
    expect(calls).toEqual([{ method: 'emitSessionEvent', args: { topic, event: { name: 'chainChanged', data: 1 }, chainId: 'eip155:1' } }])
    calls.length = 0
    await bridge.syncWallet({ address: ADDRESS, chainId: 10 })
    expect(calls).toEqual([])
  })
})

describe('requests waiting for review', () => {
  async function reviewingBridge() {
    const wallet = fakeWallet(async () => '0xsignature')
    const fake = fakeKit()
    const bridge = createBridgeSessions(fake.kit, [1, 8453], wallet.getWallet, () => true)
    fake.emit('session_proposal', proposal(1, { eip155: { chains: ['eip155:8453'], methods: ['personal_sign'], events: [] } }))
    await bridge.approve(1, ADDRESS)
    fake.calls.length = 0
    return { ...fake, bridge, wallet, topic: bridge.getSnapshot().sessions[0].topic }
  }
  const tick = () => new Promise((r) => setTimeout(r, 0))

  it('holds a request until the user sends it to the wallet', async () => {
    const { bridge, calls, wallet, topic } = await reviewingBridge()
    const done = bridge.handleRequest(sessionRequest(topic, 'personal_sign', ['0xdead', ADDRESS]) as never)
    await tick()
    expect(bridge.getSnapshot().requests).toEqual([expect.objectContaining({
      key: `${topic}:7`, topic, dappName: 'Dapp', dappUrl: 'https://dapp.example', method: 'personal_sign', chainId: 'eip155:8453',
    })])
    expect(wallet.received).toEqual([])
    bridge.approveRequest(`${topic}:7`)
    await done
    expect(wallet.received).toEqual([{ method: 'personal_sign', params: ['0xdead', ADDRESS] }])
    expect(calls).toEqual([{ method: 'respondSessionRequest', args: { topic, response: { id: 7, jsonrpc: '2.0', result: '0xsignature' } } }])
    expect(bridge.getSnapshot().requests).toEqual([])
  })

  it('sends the calldata the user changed while the request waited', async () => {
    const { bridge, wallet, topic } = await reviewingBridge()
    const tx = { from: ADDRESS, to: OTHER, data: '0xaaaaaaaa', gas: '0x5208' }
    const done = bridge.handleRequest(sessionRequest(topic, 'eth_sendTransaction', [tx]) as never)
    await tick()
    bridge.approveRequest(`${topic}:7`, ['0xbbbbbbbb'])
    await done
    expect(wallet.received).toEqual([{ method: 'eth_sendTransaction', params: [{ from: ADDRESS, to: OTHER, data: '0xbbbbbbbb' }] }])
  })

  it('answers a rejected request without reaching the wallet', async () => {
    const { bridge, calls, wallet, topic } = await reviewingBridge()
    const done = bridge.handleRequest(sessionRequest(topic, 'personal_sign', ['0xdead', ADDRESS]) as never)
    await tick()
    bridge.rejectRequest(`${topic}:7`)
    await done
    expect(wallet.received).toEqual([])
    expect(calls[0]).toMatchObject({ args: { response: { id: 7, error: { code: 4001 } } } })
  })

  it('rejects the pending requests of a session that is disconnected or ends', async () => {
    const { bridge, wallet, topic } = await reviewingBridge()
    const first = bridge.handleRequest(sessionRequest(topic, 'personal_sign', ['0xdead', ADDRESS]) as never)
    await tick()
    await bridge.disconnect(topic)
    await first
    expect(bridge.getSnapshot().requests).toEqual([])

    const again = await reviewingBridge()
    const second = again.bridge.handleRequest(sessionRequest(again.topic, 'personal_sign', ['0xdead', ADDRESS]) as never)
    await tick()
    again.emit('session_delete', { id: 0, topic: again.topic })
    await second
    expect(again.bridge.getSnapshot().requests).toEqual([])
    expect(wallet.received).toEqual([])
    expect(again.wallet.received).toEqual([])
  })

  it('answers accounts at once even while reviewing', async () => {
    const { bridge, calls, topic } = await reviewingBridge()
    await bridge.handleRequest(sessionRequest(topic, 'eth_accounts', []) as never)
    expect(bridge.getSnapshot().requests).toEqual([])
    expect(calls[0]).toMatchObject({ args: { response: { result: [ADDRESS] } } })
  })
})
