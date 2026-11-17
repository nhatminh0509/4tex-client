import { describe, expect, it } from 'vitest'
import { BRIDGE_EVENTS, BRIDGE_METHODS, buildNamespaces, checkProposal } from './namespaces'

const SUPPORTED = [1, 8453]

describe('checkProposal', () => {
  it('approves the requested chains this app supports, required and optional', () => {
    expect(checkProposal({
      requiredNamespaces: { eip155: { chains: ['eip155:8453'], methods: ['personal_sign'], events: [] } },
      optionalNamespaces: { eip155: { chains: ['eip155:1', 'eip155:10'], methods: ['wallet_switchEthereumChain'] } },
    }, SUPPORTED)).toEqual({ ok: true, chainIds: [8453, 1] })
  })

  it('reads a chain named in the namespace key', () => {
    expect(checkProposal({ requiredNamespaces: { 'eip155:1': { methods: ['eth_sendTransaction'] } } }, SUPPORTED))
      .toEqual({ ok: true, chainIds: [1] })
  })

  it('refuses a required chain this app does not support', () => {
    const check = checkProposal({ requiredNamespaces: { eip155: { chains: ['eip155:10'], methods: [] } } }, SUPPORTED)
    expect(check).toMatchObject({ ok: false })
    expect(!check.ok && check.reason).toContain('eip155:10')
  })

  it('refuses a required method the bridge does not forward', () => {
    const check = checkProposal({ requiredNamespaces: { eip155: { chains: ['eip155:1'], methods: ['eth_sign', 'personal_sign'] } } }, SUPPORTED)
    expect(!check.ok && check.reason).toContain('eth_sign')
  })

  it('refuses a required non-EVM namespace', () => {
    const check = checkProposal({ requiredNamespaces: { solana: { chains: ['solana:main'], methods: [] } } }, SUPPORTED)
    expect(!check.ok && check.reason).toContain('solana')
  })

  it('refuses a proposal with no supported chain at all', () => {
    expect(checkProposal({ optionalNamespaces: { eip155: { chains: ['eip155:10'] } } }, SUPPORTED)).toMatchObject({ ok: false })
    expect(checkProposal({}, SUPPORTED)).toMatchObject({ ok: false })
  })
})

describe('buildNamespaces', () => {
  it('offers the forwarded methods and the address on every approved chain', () => {
    const address = '0x00000000000000000000000000000000000000aa'
    expect(buildNamespaces([8453, 1], address)).toEqual({
      eip155: {
        chains: ['eip155:8453', 'eip155:1'],
        methods: [...BRIDGE_METHODS],
        events: [...BRIDGE_EVENTS],
        accounts: [`eip155:8453:${address}`, `eip155:1:${address}`],
      },
    })
  })
})
