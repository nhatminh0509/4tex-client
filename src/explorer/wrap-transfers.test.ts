import { describe, expect, it } from 'vitest'
import { encodeAbiParameters, getAddress, pad, type Hex } from 'viem'
import { wrapTransfers } from './transfers'
import type { RawLog } from './decode'

const WETH = getAddress('0x4200000000000000000000000000000000000006')
const OTHER = getAddress('0x1111111111111111111111111111111111111111')
const USER = getAddress('0x2222222222222222222222222222222222222222')
const DEPOSIT: Hex = '0xe1fffcc4923d04b559f4d29a8bfc6cda04eb5b0d3c460751c2402c5c5cc9109c'
const WITHDRAWAL: Hex = '0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65'
const log = (address: Hex, topic: Hex, value: bigint, logIndex: number) =>
  ({ address, topics: [topic, pad(USER, { size: 32 })], data: encodeAbiParameters([{ type: 'uint256' }], [value]), logIndex }) as unknown as RawLog

describe('wrapTransfers', () => {
  it('reads Deposit as WETH coming out of its contract and Withdrawal as WETH going into it', () => {
    expect(wrapTransfers([log(WETH, DEPOSIT, 5n, 1), log(WETH, WITHDRAWAL, 3n, 4)], WETH)).toEqual([
      { logIndex: 1, token: WETH, from: WETH, to: USER, value: 5n, kind: 'wrap' },
      { logIndex: 4, token: WETH, from: USER, to: WETH, value: 3n, kind: 'unwrap' },
    ])
  })

  it('ignores the same events from another contract', () => {
    expect(wrapTransfers([log(OTHER, DEPOSIT, 5n, 1)], WETH)).toEqual([])
  })
})
