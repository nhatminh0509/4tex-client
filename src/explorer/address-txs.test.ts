import { describe, expect, it } from 'vitest'
import { getAddress } from 'viem'
import { mapAddressTx } from './address-txs'

const ME = getAddress('0xef8f0f75d3d4a5b1c2e3f4a5b6c7d8e09273a58d')
const OTHER = getAddress('0xc925b33012345678901234567890123456781c4a')
const HASH = `0x${'ab'.repeat(32)}`

const item = (over: Record<string, unknown> = {}) => ({
  hash: HASH,
  block_number: 58885049,
  timestamp: '2026-11-18T10:00:00.000000Z',
  from: { hash: ME.toLowerCase() },
  to: { hash: OTHER.toLowerCase() },
  value: '0',
  gas_used: '21000',
  gas_price: '1000000',
  raw_input: '0xa9059cbb0000000000000000000000000000000000000000000000000000000000000001',
  ...over,
})

describe('mapAddressTx', () => {
  it('marks an outgoing transaction OUT and reads the selector and fee', () => {
    const row = mapAddressTx(item(), ME)
    expect(row).toMatchObject({
      hash: HASH,
      block: 58885049n,
      direction: 'OUT',
      method: '0xa9059cbb',
      value: 0n,
      fee: 21000n * 1000000n,
      from: ME,
      to: OTHER,
    })
    expect(row?.timestamp).toBe(Math.floor(Date.parse('2026-11-18T10:00:00Z') / 1000))
  })

  it('marks a received transaction IN', () => {
    const row = mapAddressTx(item({ from: { hash: OTHER.toLowerCase() }, to: { hash: ME.toLowerCase() } }), ME)
    expect(row?.direction).toBe('IN')
  })

  it('marks a transaction the address sends to itself SELF', () => {
    const row = mapAddressTx(item({ to: { hash: ME.toLowerCase() } }), ME)
    expect(row?.direction).toBe('SELF')
  })

  it('leaves to undefined for a contract creation and method undefined for a plain transfer', () => {
    const row = mapAddressTx(item({ to: null, raw_input: '0x' }), ME)
    expect(row?.to).toBeUndefined()
    expect(row?.method).toBeUndefined()
  })

  it('has no block, timestamp or fee while the transaction is pending', () => {
    const row = mapAddressTx(item({ block_number: null, timestamp: null, gas_used: null }), ME)
    expect(row?.block).toBeUndefined()
    expect(row?.timestamp).toBeUndefined()
    expect(row?.fee).toBeUndefined()
  })

  it('skips an item without a hash or a sender', () => {
    expect(mapAddressTx(item({ hash: undefined }), ME)).toBeUndefined()
    expect(mapAddressTx(item({ from: null }), ME)).toBeUndefined()
    expect(mapAddressTx('not an object', ME)).toBeUndefined()
  })
})
