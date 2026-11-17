import { describe, expect, it } from 'vitest'
import { forwardRequest, toRpcError, type ForwardWallet } from './forward'

const ADDRESS = '0x00000000000000000000000000000000000000Aa'
const OTHER = '0x00000000000000000000000000000000000000bb'
const SESSION = { chainIds: [1, 8453] }

function wallet(overrides: Partial<ForwardWallet> = {}) {
  const received: { method: string; params?: unknown }[] = []
  const w: ForwardWallet = {
    address: ADDRESS,
    chainId: 8453,
    request: async (args) => { received.push(args); return `answer:${args.method}` },
    ...overrides,
  }
  return { w, received }
}

const req = (method: string, params?: unknown, chainId = 'eip155:8453') => ({ method, params, chainId })

describe('forwardRequest', () => {
  it.each([
    ['personal_sign', ['0xdead', ADDRESS]],
    ['eth_signTypedData_v4', [ADDRESS, '{"domain":{}}']],
    ['eth_sendTransaction', [{ from: ADDRESS, to: OTHER, value: '0x1' }]],
  ])('forwards %s to the wallet with its parameters unchanged', async (method, params) => {
    const { w, received } = wallet()
    expect(await forwardRequest(req(method, params), SESSION, w)).toEqual({ result: `answer:${method}` })
    expect(received).toEqual([{ method, params }])
  })

  it('matches the signer to the wallet whatever its letter case', async () => {
    const { w } = wallet()
    expect(await forwardRequest(req('personal_sign', ['0xdead', ADDRESS.toLowerCase()]), SESSION, w)).toEqual({ result: 'answer:personal_sign' })
  })

  it('answers accounts and chain itself, without a wallet prompt, even while the wallet is on another chain', async () => {
    const { w, received } = wallet({ chainId: 1 })
    expect(await forwardRequest(req('eth_accounts'), SESSION, w)).toEqual({ result: [ADDRESS] })
    expect(await forwardRequest(req('eth_requestAccounts'), SESSION, w)).toEqual({ result: [ADDRESS] })
    expect(await forwardRequest(req('eth_chainId'), SESSION, w)).toEqual({ result: '0x1' })
    expect(received).toEqual([])
  })

  it('refuses a signature or transaction for a chain the wallet is not on, without switching it', async () => {
    const { w, received } = wallet({ chainId: 1 })
    const outcome = await forwardRequest(req('eth_sendTransaction', [{ from: ADDRESS }]), SESSION, w)
    expect(outcome).toMatchObject({ error: { code: 4901 } })
    expect(received).toEqual([])
  })

  it('refuses a chain the session was not approved for', async () => {
    const { w, received } = wallet({ chainId: 10 })
    expect(await forwardRequest(req('personal_sign', ['0x', ADDRESS], 'eip155:10'), SESSION, w)).toMatchObject({ error: { code: 4100 } })
    expect(received).toEqual([])
  })

  it('refuses to sign for an account other than the connected one', async () => {
    const { w, received } = wallet()
    expect(await forwardRequest(req('personal_sign', ['0xdead', OTHER]), SESSION, w)).toMatchObject({ error: { code: 4100 } })
    expect(await forwardRequest(req('eth_signTypedData_v4', [OTHER, '{}']), SESSION, w)).toMatchObject({ error: { code: 4100 } })
    expect(await forwardRequest(req('eth_sendTransaction', [{ to: OTHER }]), SESSION, w)).toMatchObject({ error: { code: 4100 } })
    expect(received).toEqual([])
  })

  it('refuses methods the bridge does not forward', async () => {
    const { w, received } = wallet()
    expect(await forwardRequest(req('eth_sign', [ADDRESS, '0x']), SESSION, w)).toMatchObject({ error: { code: 4200 } })
    expect(await forwardRequest(req('wallet_switchEthereumChain', [{ chainId: '0x1' }]), SESSION, w)).toMatchObject({ error: { code: 4200 } })
    expect(received).toEqual([])
  })

  it('refuses every request once the session is gone, or when no wallet is connected', async () => {
    const { w } = wallet()
    expect(await forwardRequest(req('eth_accounts'), undefined, w)).toMatchObject({ error: { code: 4100 } })
    expect(await forwardRequest(req('eth_accounts'), SESSION, {})).toMatchObject({ error: { code: 4900 } })
  })

  it('passes a wallet error back with its own code', async () => {
    const { w } = wallet({ request: async () => { throw Object.assign(new Error('User rejected the request.\nDetails: ...'), { code: 4001 }) } })
    expect(await forwardRequest(req('personal_sign', ['0xdead', ADDRESS]), SESSION, w))
      .toEqual({ error: { code: 4001, message: 'User rejected the request.' } })
  })
})

describe('toRpcError', () => {
  it('keeps a numeric code and the first line of the message, else reports an internal error', () => {
    expect(toRpcError({ code: 4001, message: 'no' })).toEqual({ code: 4001, message: 'no' })
    expect(toRpcError({ code: 'x', shortMessage: 'short', message: 'long\nmore' })).toEqual({ code: -32603, message: 'short' })
    expect(toRpcError('boom')).toEqual({ code: -32603, message: 'boom' })
  })
})
