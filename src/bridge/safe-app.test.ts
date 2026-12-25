import { describe, expect, it } from 'vitest'
import { hashMessage, hashTypedData, stringToHex, verifyMessage, verifyTypedData, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { base } from 'viem/chains'
import type { ForwardWallet } from './forward'
import { createSafeAppHost, walletTypedData, type SafeAppDeps, type SafeAppResponse } from './safe-app'

const account = privateKeyToAccount(generatePrivateKey())
const TO = '0x00000000000000000000000000000000000000bb'
const DAPP = 'https://dapp.example'
const hashOf = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex

function setup(options: { review?: boolean; wallet?: Partial<ForwardWallet>; deps?: Partial<SafeAppDeps> } = {}) {
  const received: { method: string; params?: unknown }[] = []
  const events: string[] = []
  const wallet: ForwardWallet = {
    address: account.address,
    chainId: 8453,
    request: async (args) => {
      received.push(args)
      if (args.method === 'personal_sign') return account.signMessage({ message: { raw: (args.params as Hex[])[0] } })
      if (args.method === 'eth_signTypedData_v4') return account.signTypedData(JSON.parse((args.params as string[])[1]))
      events.push(`send ${received.length}`)
      return hashOf(received.length)
    },
    ...options.wallet,
  }
  const host = createSafeAppHost({
    identity: () => ({ address: wallet.address, chainId: wallet.chainId }),
    getWallet: async () => wallet,
    reviewRequests: () => options.review ?? false,
    chain: (id) => (id === 8453 ? base : undefined),
    rpc: async () => null,
    confirm: async (_chainId, hash) => { events.push(`confirm ${Number(hash)}`) },
    appOrigin: 'https://tools.example',
    ...options.deps,
  })
  host.open(`${DAPP}/swap`)
  let id = 0
  const message = (method: string, params?: unknown) => ({ id: `m${++id}`, method, params, env: { sdkVersion: '9.1.0' } })
  const ask = (method: string, params?: unknown, origin = DAPP) =>
    new Promise<SafeAppResponse>((resolve) => host.receive(message(method, params), origin, resolve))
  const data = async (method: string, params?: unknown) => {
    const response = await ask(method, params)
    if (!response.success) throw new Error(response.error)
    return response.data
  }
  return { host, wallet, received, events, ask, data, message }
}

const pendingOf = async (host: ReturnType<typeof setup>['host']) => {
  await new Promise((r) => setTimeout(r))
  return host.getSnapshot().requests
}

describe('safe app host', () => {
  it('gives the account before returning, since dapps wait only a few milliseconds for it', () => {
    const { host, message } = setup()
    const responses: SafeAppResponse[] = []
    const request = message('getSafeInfo')
    host.receive(request, DAPP, (r) => responses.push(r))
    expect(responses).toEqual([expect.objectContaining({ id: request.id, success: true, version: '9.1.0' })])
    expect(responses[0]).toMatchObject({ data: { safeAddress: account.address, chainId: 8453, owners: [account.address], threshold: 1, isReadOnly: false } })
    expect(host.getSnapshot().givenTo).toBe(DAPP)
  })

  it('refuses the account while no wallet is connected, or on a network the app does not know', async () => {
    expect(await setup({ wallet: { address: undefined } }).ask('getSafeInfo')).toMatchObject({ success: false })
    expect(await setup({ wallet: { chainId: 5 } }).ask('getSafeInfo')).toMatchObject({ success: false, error: expect.stringContaining('chain 5') })
  })

  it('leaves messages alone that are not the Safe Apps SDK\'s, and refuses methods it does not know', async () => {
    const { host, ask } = setup()
    const respond = () => { throw new Error('answered') }
    for (const data of [null, 'hi', 1, {}, { method: 'getSafeInfo' }, { id: '1', method: 'getSafeInfo' }, { id: 1, method: 'getSafeInfo', env: { sdkVersion: '9' } }]) {
      host.receive(data, DAPP, respond)
    }
    expect(await ask('requestAddressBook')).toMatchObject({ success: false })
    expect(await ask('toString')).toMatchObject({ success: false, error: 'The bridge does not support toString.' })
  })

  it('runs reads on the account\'s chain and nothing that signs or sends', async () => {
    const calls: unknown[] = []
    const { data, ask } = setup({ deps: { rpc: async (...args) => { calls.push(args); return '0x1' } } })
    expect(await data('rpcCall', { call: 'eth_getBalance', params: [TO, 'latest'] })).toBe('0x1')
    expect(calls).toEqual([[8453, 'eth_getBalance', [TO, 'latest']]])
    for (const call of ['eth_sendTransaction', 'eth_sendRawTransaction', 'personal_sign', 'eth_accounts', 'debug_traceCall']) {
      expect(await ask('rpcCall', { call, params: [] })).toMatchObject({ success: false })
    }
    expect(calls).toHaveLength(1)
  })

  it('sends a transaction from the account with its value as hex, whatever form the dapp gave it in', async () => {
    for (const value of ['1000', '0x3e8', 1000]) {
      const { data, received } = setup()
      expect(await data('sendTransactions', { txs: [{ to: TO, value, data: '0xabcd' }], params: { safeTxGas: 5 } })).toEqual({ safeTxHash: hashOf(1) })
      expect(received).toEqual([{ method: 'eth_sendTransaction', params: [{ from: account.address, to: TO, value: '0x3e8', data: '0xabcd' }] }])
    }
  })

  it('refuses malformed transactions without asking the wallet', async () => {
    const { ask, received } = setup()
    for (const tx of [{ value: '0', data: '0x' }, { to: 'vitalik.eth', value: '0' }, { to: TO, value: '1.5' }, { to: TO, value: '-1' }, { to: TO, value: '0', data: 'abc' }, { to: TO, value: '0', data: '0xabc' }, null]) {
      expect(await ask('sendTransactions', { txs: [{ to: TO, value: '0' }, tx] })).toMatchObject({ success: false, error: expect.stringContaining('Transaction 2') })
    }
    expect(await ask('sendTransactions', { txs: [] })).toMatchObject({ success: false })
    expect(received).toEqual([])
  })

  it('sends a batch one by one, each after the one before it was confirmed, and answers with the last hash', async () => {
    const { data, events } = setup()
    const tx = { to: TO, value: '0', data: '0x' }
    expect(await data('sendTransactions', { txs: [tx, tx, tx] })).toEqual({ safeTxHash: hashOf(3) })
    expect(events).toEqual(['send 1', 'confirm 1', 'send 2', 'confirm 2', 'send 3'])
  })

  it('stops a batch at the first transaction that fails, and says which were sent', async () => {
    const { ask, received } = setup({ deps: { confirm: async (_c, hash) => { if (Number(hash) === 2) throw new Error('0x2 reverted.') } } })
    const tx = { to: TO, value: '0', data: '0x' }
    expect(await ask('sendTransactions', { txs: [tx, tx, tx] })).toMatchObject({
      success: false, error: 'Stopped at transaction 2 of 3: 0x2 reverted. The transactions before it were already sent.',
    })
    expect(received).toHaveLength(2)
  })

  it('sends nothing more of a batch once the dapp is closed', async () => {
    let confirmed = () => {}
    const { host, received, message } = setup({ deps: { confirm: () => new Promise<void>((resolve) => { confirmed = resolve }) } })
    const tx = { to: TO, value: '0', data: '0x' }
    host.receive(message('sendTransactions', { txs: [tx, tx] }), DAPP, () => { throw new Error('answered') })
    await pendingOf(host)
    expect(host.getSnapshot().confirming).toEqual({ step: 1, total: 2 })
    host.open(undefined)
    confirmed()
    await pendingOf(host)
    expect(received).toHaveLength(1)
    expect(host.getSnapshot()).toEqual({ requests: [], givenTo: undefined, confirming: undefined })
  })

  it('waits for the user once per request, a batch included, and forwards only after approval', async () => {
    const { host, ask, received } = setup({ review: true })
    const tx = { to: TO, value: '0', data: '0x' }
    const answer = ask('sendTransactions', { txs: [tx, tx] })
    const [request] = await pendingOf(host)
    expect(request).toMatchObject({ origin: DAPP, foreign: false, method: 'eth_sendTransaction', chainId: 'eip155:8453' })
    expect(request.calls).toHaveLength(2)
    expect(received).toEqual([])
    host.approveRequest(request.key)
    expect(await answer).toMatchObject({ success: true })
    expect(received).toHaveLength(2)
    expect(host.getSnapshot().requests).toEqual([])
  })

  it('sends the calldata the user changed while the request waited', async () => {
    const { host, ask, received } = setup({ review: true })
    const answer = ask('sendTransactions', { txs: [{ to: TO, value: '0', data: '0xaaaaaaaa' }] })
    host.approveRequest((await pendingOf(host))[0].key, ['0xbbbbbbbb'])
    expect(await answer).toMatchObject({ success: true })
    expect(received).toEqual([{ method: 'eth_sendTransaction', params: [expect.objectContaining({ to: TO, data: '0xbbbbbbbb' })] }])
  })

  it('answers a rejected request without asking the wallet', async () => {
    const { host, ask, received } = setup({ review: true })
    const answer = ask('signMessage', { message: 'hello' })
    host.rejectRequest((await pendingOf(host))[0].key)
    expect(await answer).toMatchObject({ success: false, error: expect.stringContaining('rejected') })
    expect(received).toEqual([])
  })

  it('always reviews a request from another site than the one opened', async () => {
    const { host, ask } = setup({ review: false })
    void ask('signMessage', { message: 'hello' }, 'https://evil.example')
    expect((await pendingOf(host))[0]).toMatchObject({ origin: 'https://evil.example', foreign: true })
  })

  it('takes a site and its www. address for the same site, and no other subdomain', async () => {
    for (const [origin, foreign] of [['https://www.dapp.example', false], ['https://evil.dapp.example', true], ['http://dapp.example', true]] as const) {
      const { host, ask } = setup({ review: true })
      void ask('signMessage', { message: 'hello' }, origin)
      expect((await pendingOf(host))[0].foreign, origin).toBe(foreign)
    }
  })

  it('does not answer a page that was closed while its request waited', async () => {
    const { host, message, received } = setup({ review: true })
    host.receive(message('signMessage', { message: 'hello' }), DAPP, () => { throw new Error('answered') })
    expect(await pendingOf(host)).toHaveLength(1)
    host.open(`${DAPP}/swap`)
    expect(await pendingOf(host)).toEqual([])
    expect(received).toEqual([])
  })

  it('signs text and hex messages as the bytes the dapp means, and keeps the signature for a later look-up', async () => {
    const { data } = setup()
    const signed = (await data('signMessage', { message: 'hello' })) as { messageHash: Hex; signature: Hex }
    expect(signed.messageHash).toBe(hashMessage('hello'))
    expect(await verifyMessage({ address: account.address, message: 'hello', signature: signed.signature })).toBe(true)
    expect(await data('getOffChainSignature', signed.messageHash)).toBe(signed.signature)
    const hex = (await data('signMessage', { message: stringToHex('hello') })) as { signature: Hex }
    expect(hex.signature).toBe(signed.signature)
  })

  it('signs typed data whose domain type and primary type the dapp left out', async () => {
    const { data } = setup()
    const domain = { name: 'Dapp', chainId: 8453, verifyingContract: TO } as const
    const types = { Order: [{ name: 'maker', type: 'Person' }, { name: 'amount', type: 'uint256' }], Person: [{ name: 'wallet', type: 'address' }] }
    const message = { maker: { wallet: TO }, amount: 5n } as const
    const { signature } = (await data('signTypedMessage', { typedData: { domain, types, message } })) as { signature: Hex }
    expect(await verifyTypedData({ address: account.address, domain, types, primaryType: 'Order', message, signature })).toBe(true)
  })

  it('tells the state of a transaction by its own hash', async () => {
    const receipts: Record<string, unknown> = { [hashOf(7)]: { status: '0x1' }, [hashOf(8)]: { status: '0x0' } }
    const { data, ask } = setup({ deps: { rpc: async (_c, method, [hash]) => (method === 'eth_getTransactionReceipt' ? receipts[hash as string] ?? null : null) } })
    expect(await data('getTxBySafeTxHash', { safeTxHash: hashOf(7) })).toMatchObject({ txStatus: 'SUCCESS', txHash: hashOf(7) })
    expect(await data('getTxBySafeTxHash', { safeTxHash: hashOf(8) })).toMatchObject({ txStatus: 'FAILED' })
    expect(await ask('getTxBySafeTxHash', { safeTxHash: hashOf(1) })).toMatchObject({ success: false })
    await data('sendTransactions', { txs: [{ to: TO, value: '0', data: '0x' }] })
    expect(await data('getTxBySafeTxHash', { safeTxHash: hashOf(1) })).toMatchObject({ txStatus: 'AWAITING_EXECUTION' })
  })
})

describe('walletTypedData', () => {
  const types = { Mail: [{ name: 'text', type: 'string' }] }

  it('hashes a chain id given as text like one given as a number', () => {
    const expected = hashTypedData({ domain: { name: 'A', chainId: 1 }, types, primaryType: 'Mail', message: { text: 'x' } })
    expect(walletTypedData({ domain: { name: 'A', chainId: '1' }, types, message: { text: 'x' } }).hash).toBe(expected)
  })

  it('keeps the types and primary type the dapp gave', () => {
    const given = { domain: {}, types: { EIP712Domain: [], ...types, Other: [{ name: 'n', type: 'uint256' }] }, primaryType: 'Mail', message: { text: 'x' } }
    expect(JSON.parse(walletTypedData(given).json)).toEqual(given)
  })

  it('refuses typed data whose primary type cannot be told', () => {
    expect(() => walletTypedData({ domain: {}, types: { ...types, Other: [{ name: 'n', type: 'uint256' }] }, message: {} })).toThrow('primary type')
    expect(() => walletTypedData(undefined)).toThrow('without types')
  })
})
