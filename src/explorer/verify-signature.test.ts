import { describe, expect, it, vi } from 'vitest'
import { privateKeyToAccount } from 'viem/accounts'
import { hashMessage, type Hex } from 'viem'
import { parseTypedData } from './typed-data'
import { recoverSigner, verifySignature } from './verify-signature'

// The first anvil test key; never holds real funds.
const account = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80')
const SMART_ACCOUNT = '0x1111111111111111111111111111111111111111'

const typed = parseTypedData(JSON.stringify({
  domain: { name: 'Exchange', version: '1', chainId: 1, verifyingContract: '0xCcCCccccCCCCcCCCCCCcCcCccCcCCCcCcccccccC' },
  types: { Order: [{ name: 'maker', type: 'address' }, { name: 'amount', type: 'uint256' }] },
  primaryType: 'Order',
  message: { maker: account.address, amount: '1000000' },
}))

const flip = (sig: Hex): Hex => `${sig.slice(0, 10)}${sig[10] === '0' ? '1' : '0'}${sig.slice(11)}` as Hex

describe('verifySignature', () => {
  it('accepts a message signed by the address, with no RPC call', async () => {
    const signature = await account.signMessage({ message: 'hello' })
    expect(await verifySignature({ address: account.address, signature, payload: { kind: 'message', message: 'hello' } }))
      .toEqual({ valid: true, signer: 'eoa', recovered: account.address })
  })

  it('accepts typed data signed by the address and rejects a changed signature', async () => {
    const signature = await account.signTypedData(typed as never)
    const payload = { kind: 'typed', data: typed } as const
    expect(await verifySignature({ address: account.address, signature, payload })).toMatchObject({ valid: true, recovered: account.address })
    expect(await verifySignature({ address: account.address, signature: flip(signature), payload })).toMatchObject({ valid: false })
  })

  it('checks a contract account on chain', async () => {
    const signature = await account.signMessage({ message: 'hello' })
    const client = { getCode: vi.fn(async () => '0x6080' as Hex), verifyHash: vi.fn(async () => true) }
    const result = await verifySignature({ client, address: SMART_ACCOUNT, signature, payload: { kind: 'message', message: 'hello' } })
    expect(result).toEqual({ valid: true, signer: 'erc1271', recovered: account.address })
    expect(client.verifyHash).toHaveBeenCalledWith(expect.objectContaining({ address: SMART_ACCOUNT, signature }))
  })

  it('returns an RPC failure as an error', async () => {
    const signature = await account.signMessage({ message: 'hello' })
    const client = { getCode: async () => '0x' as Hex, verifyHash: async () => { throw new Error('rate limited') } }
    expect(await verifySignature({ client, address: SMART_ACCOUNT, signature, payload: { kind: 'message', message: 'hello' } }))
      .toEqual({ error: 'rate limited' })
  })
})

describe('recoverSigner', () => {
  it('recovers the signer of a message and of typed data, with the signed hash', async () => {
    const message = await account.signMessage({ message: 'hello' })
    expect(await recoverSigner({ signature: message, payload: { kind: 'message', message: 'hello' } }))
      .toEqual({ recovered: account.address, hash: hashMessage('hello') })
    const typedSig = await account.signTypedData(typed as never)
    expect(await recoverSigner({ signature: ` ${typedSig} `, payload: { kind: 'typed', data: typed } })).toMatchObject({ recovered: account.address })
  })

  it('says why a signature cannot be recovered', async () => {
    const payload = { kind: 'message', message: 'hello' } as const
    expect(await recoverSigner({ signature: 'nope', payload })).toEqual({ error: expect.stringMatching(/hex/) })
    expect(await recoverSigner({ signature: `0x${'11'.repeat(100)}`, payload })).toEqual({ error: expect.stringMatching(/100/) })
  })
})
