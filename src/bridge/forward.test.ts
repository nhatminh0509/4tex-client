import { describe, expect, it } from 'vitest'
import { forwardBatch, forwardRequest, toRpcError, withCalldata, type ForwardWallet, type ReviewDecision } from './forward'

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
  return { w, get: async () => w, received }
}

const req = (method: string, params?: unknown, chainId = 'eip155:8453') => ({ method, params, chainId })

describe('forwardRequest', () => {
  it.each([
    ['personal_sign', ['0xdead', ADDRESS]],
    ['eth_signTypedData_v4', [ADDRESS, '{"domain":{}}']],
    ['eth_sendTransaction', [{ from: ADDRESS, to: OTHER, value: '0x1' }]],
  ])('forwards %s to the wallet with its parameters unchanged', async (method, params) => {
    const { get, received } = wallet()
    expect(await forwardRequest(req(method, params), SESSION, get)).toEqual({ result: `answer:${method}` })
    expect(received).toEqual([{ method, params }])
  })

  it('matches the signer to the wallet whatever its letter case', async () => {
    const { get } = wallet()
    expect(await forwardRequest(req('personal_sign', ['0xdead', ADDRESS.toLowerCase()]), SESSION, get)).toEqual({ result: 'answer:personal_sign' })
  })

  it('answers accounts and chain itself, without a wallet prompt, even while the wallet is on another chain', async () => {
    const { get, received } = wallet({ chainId: 1 })
    expect(await forwardRequest(req('eth_accounts'), SESSION, get)).toEqual({ result: [ADDRESS] })
    expect(await forwardRequest(req('eth_requestAccounts'), SESSION, get)).toEqual({ result: [ADDRESS] })
    expect(await forwardRequest(req('eth_chainId'), SESSION, get)).toEqual({ result: '0x1' })
    expect(received).toEqual([])
  })

  it('refuses a signature or transaction for a chain the wallet is not on, without switching it', async () => {
    const { get, received } = wallet({ chainId: 1 })
    const outcome = await forwardRequest(req('eth_sendTransaction', [{ from: ADDRESS }]), SESSION, get)
    expect(outcome).toMatchObject({ error: { code: 4901 } })
    expect(received).toEqual([])
  })

  it('refuses a chain the session was not approved for', async () => {
    const { get, received } = wallet({ chainId: 10 })
    expect(await forwardRequest(req('personal_sign', ['0x', ADDRESS], 'eip155:10'), SESSION, get)).toMatchObject({ error: { code: 4100 } })
    expect(received).toEqual([])
  })

  it('refuses to sign for an account other than the connected one', async () => {
    const { get, received } = wallet()
    expect(await forwardRequest(req('personal_sign', ['0xdead', OTHER]), SESSION, get)).toMatchObject({ error: { code: 4100 } })
    expect(await forwardRequest(req('eth_signTypedData_v4', [OTHER, '{}']), SESSION, get)).toMatchObject({ error: { code: 4100 } })
    expect(await forwardRequest(req('eth_sendTransaction', [{ to: OTHER }]), SESSION, get)).toMatchObject({ error: { code: 4100 } })
    expect(received).toEqual([])
  })

  it('refuses methods the bridge does not forward', async () => {
    const { get, received } = wallet()
    expect(await forwardRequest(req('eth_sign', [ADDRESS, '0x']), SESSION, get)).toMatchObject({ error: { code: 4200 } })
    expect(await forwardRequest(req('wallet_switchEthereumChain', [{ chainId: '0x1' }]), SESSION, get)).toMatchObject({ error: { code: 4200 } })
    expect(received).toEqual([])
  })

  it('refuses every request once the session is gone, or when no wallet is connected', async () => {
    const { get } = wallet()
    expect(await forwardRequest(req('eth_accounts'), undefined, get)).toMatchObject({ error: { code: 4100 } })
    expect(await forwardRequest(req('eth_accounts'), SESSION, async () => ({}))).toMatchObject({ error: { code: 4900 } })
  })

  it('passes a wallet error back with its own code', async () => {
    const { get } = wallet({ request: async () => { throw Object.assign(new Error('User rejected the request.\nDetails: ...'), { code: 4001 }) } })
    expect(await forwardRequest(req('personal_sign', ['0xdead', ADDRESS]), SESSION, get))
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

describe('review in the bridge', () => {
  it('asks before forwarding, and forwards only what the user approves', async () => {
    const { get, received } = wallet()
    let asked = 0
    const approve = async () => { asked++; return { approved: true } as const }
    const deny = async () => { asked++; return { approved: false } as const }
    expect(await forwardRequest(req('personal_sign', ['0xdead', ADDRESS]), SESSION, get, approve)).toEqual({ result: 'answer:personal_sign' })
    expect(await forwardRequest(req('personal_sign', ['0xbeef', ADDRESS]), SESSION, get, deny))
      .toEqual({ error: { code: 4001, message: 'The request was rejected in the bridge.' } })
    expect(asked).toBe(2)
    expect(received).toEqual([{ method: 'personal_sign', params: ['0xdead', ADDRESS] }])
  })

  it('never asks about what the bridge answers itself or refuses', async () => {
    const { get } = wallet()
    let asked = 0
    const review = async () => { asked++; return { approved: true } as const }
    await forwardRequest(req('eth_accounts'), SESSION, get, review)
    await forwardRequest(req('eth_chainId'), SESSION, get, review)
    await forwardRequest(req('eth_sign', [ADDRESS, '0x']), SESSION, get, review)
    await forwardRequest(req('personal_sign', ['0xdead', OTHER]), SESSION, get, review)
    expect(asked).toBe(0)
  })

  it('checks the request again after review, against the wallet as it is then', async () => {
    const received: unknown[] = []
    let chainId = 8453
    const get = async (): Promise<ForwardWallet> => ({ address: ADDRESS, chainId, request: async (args) => { received.push(args); return 'x' } })
    const review = async () => { chainId = 1; return { approved: true } as const }
    expect(await forwardRequest(req('personal_sign', ['0xdead', ADDRESS]), SESSION, get, review)).toMatchObject({ error: { code: 4901 } })
    expect(received).toEqual([])
  })
})

describe('calldata edited in the review', () => {
  const approve = (...calldata: Extract<ReviewDecision, { approved: true }>['calldata'] & {}) => async (): Promise<ReviewDecision> => ({ approved: true, calldata })
  const tx = { from: ADDRESS, to: OTHER, value: '0x1', data: '0xaaaaaaaa', gas: '0x5208', maxFeePerGas: '0x3' }

  it('sends the edited calldata without the gas limit meant for the original, and changes nothing else', async () => {
    const { get, received } = wallet()
    await forwardRequest(req('eth_sendTransaction', [tx]), SESSION, get, approve('0xbbbbbbbb'))
    expect(received).toEqual([{ method: 'eth_sendTransaction', params: [{ from: ADDRESS, to: OTHER, value: '0x1', maxFeePerGas: '0x3', data: '0xbbbbbbbb' }] }])
    expect(tx.data).toBe('0xaaaaaaaa')
  })

  it('leaves one calldata in a transaction that named it input', () => {
    expect(withCalldata({ to: OTHER, input: '0xaaaaaaaa', gasLimit: '0x1' }, '0xbbbbbbbb')).toEqual({ to: OTHER, data: '0xbbbbbbbb' })
    expect(withCalldata({ to: OTHER, data: '0xaaaaaaaa', input: '0xaaaaaaaa' }, '0xbbbbbbbb')).toEqual({ to: OTHER, data: '0xbbbbbbbb' })
  })

  it('keeps the transaction as asked, gas included, when nothing was changed or the change was put back', async () => {
    for (const calldata of [undefined, '0xAAAAAAAA'] as const) {
      const { get, received } = wallet()
      await forwardRequest(req('eth_sendTransaction', [tx]), SESSION, get, approve(calldata))
      expect(received).toEqual([{ method: 'eth_sendTransaction', params: [tx] }])
    }
  })

  it('never changes what is signed', async () => {
    const { get, received } = wallet()
    await forwardRequest(req('personal_sign', ['0xdead', ADDRESS]), SESSION, get, approve('0xbbbbbbbb'))
    expect(received).toEqual([{ method: 'personal_sign', params: ['0xdead', ADDRESS] }])
  })

  it('changes only the edited transaction of a batch, sent one by one or handled together', async () => {
    const txs = ['0xaaaaaaaa', '0xcccccccc'].map((data) => ({ from: ADDRESS, to: OTHER, data }))
    const edited = [txs[0], { ...txs[1], data: '0xbbbbbbbb' }]
    const one = wallet()
    await forwardBatch(txs, 'eip155:8453', () => SESSION, one.get, async () => {}, approve(undefined, '0xbbbbbbbb'))
    expect(one.received.map((r) => (r.params as unknown[])[0])).toEqual(edited)

    const batches: unknown[][] = []
    const together = wallet({ batch: async (all) => { batches.push(all) } })
    await forwardBatch(txs, 'eip155:8453', () => SESSION, together.get, async () => {}, approve(undefined, '0xbbbbbbbb'))
    expect(batches).toEqual([edited])
  })
})
