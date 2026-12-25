import { describe, expect, it } from 'vitest'
import { getAddress, stringToHex } from 'viem'
import { describeRequest, readableMessage } from './describe'

const ADDRESS = '0x00000000000000000000000000000000000000aa'
const TO = '0x00000000000000000000000000000000000000bb'

describe('readableMessage', () => {
  it('shows a hex message as text when it is readable', () => {
    expect(readableMessage(stringToHex('Sign in to Dapp\nNonce: 42'))).toBe('Sign in to Dapp\nNonce: 42')
    expect(readableMessage('plain text')).toBe('plain text')
  })

  it('keeps bytes that are not text as hex', () => {
    expect(readableMessage('0x00ff10')).toBe('0x00ff10')
    expect(readableMessage(`0x${'ab'.repeat(32)}`)).toBe(`0x${'ab'.repeat(32)}`)
  })
})

describe('describeRequest', () => {
  it('describes a message signature', () => {
    expect(describeRequest('personal_sign', [stringToHex('hello'), ADDRESS])).toMatchObject({
      title: 'Sign a message',
      rows: [['Account', ADDRESS], ['Message', 'hello']],
    })
  })

  it('describes typed data by its type, domain, contract and chain', () => {
    const data = JSON.stringify({ primaryType: 'Permit', domain: { name: 'USD Coin', version: '2', chainId: 8453, verifyingContract: TO }, message: { value: '1' } })
    const d = describeRequest('eth_signTypedData_v4', [ADDRESS, data])
    expect(d.title).toBe('Sign typed data')
    expect(d.rows).toEqual([['Account', ADDRESS], ['Type', 'Permit'], ['Domain', 'USD Coin v2'], ['Contract', TO], ['Chain id', '8453']])
    expect(d.raw).toContain('"primaryType": "Permit"')
  })

  it('describes a transaction with its value in the native currency and the size of its data', () => {
    const d = describeRequest('eth_sendTransaction', [{ from: ADDRESS, to: TO, value: '0xde0b6b3a7640000', data: '0xa9059cbb' + '00'.repeat(64), gas: '0x5208' }], 'ETH')
    expect(d.title).toBe('Send a transaction')
    expect(d.rows).toEqual([['From', ADDRESS], ['To', TO], ['Value', '1 ETH'], ['Data', '0xa9059cbb… (68 bytes)'], ['Gas limit', '21000']])
  })

  it('gives the contract call of a transaction, and none for a transfer or a contract creation', () => {
    const data = `0xa9059cbb${'00'.repeat(64)}`
    expect(describeRequest('eth_sendTransaction', [{ from: ADDRESS, to: TO, data }]).call).toEqual({ to: getAddress(TO), data })
    expect(describeRequest('eth_sendTransaction', [{ from: ADDRESS, to: TO, input: data }]).call).toEqual({ to: getAddress(TO), data })
    expect(describeRequest('eth_sendTransaction', [{ from: ADDRESS, to: TO, data: '0x' }]).call).toBeUndefined()
    expect(describeRequest('eth_sendTransaction', [{ from: ADDRESS, data }]).call).toBeUndefined()
  })

  it('names a contract creation and a plain transfer', () => {
    expect(describeRequest('eth_sendTransaction', [{ from: ADDRESS, data: '0x6080' }]).rows).toContainEqual(['To', 'new contract'])
    expect(describeRequest('eth_sendTransaction', [{ from: ADDRESS, to: TO }], 'POL').rows).toEqual([['From', ADDRESS], ['To', TO], ['Value', '0 POL'], ['Data', 'none']])
  })

  it('keeps unreadable input instead of failing', () => {
    expect(describeRequest('eth_signTypedData_v4', [ADDRESS, '{nope']).rows).toContainEqual(['Data', 'not valid JSON'])
    expect(describeRequest('eth_sendTransaction', [{ from: ADDRESS, to: TO, value: 'lots' }]).rows).toContainEqual(['Value', 'lots ETH'])
    expect(describeRequest('eth_unknown', [1])).toEqual({ title: 'eth_unknown', rows: [], raw: '[\n  1\n]' })
  })
})
