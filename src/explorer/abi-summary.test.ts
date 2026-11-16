import { describe, expect, it } from 'vitest'
import { parseAbi } from 'viem'
import { describeAbi, matchesQuery } from './abi-summary'

const abi = parseAbi([
  'function transfer(address to, uint256 amount) returns (bool)',
  'function makeCalls(address[] targets, bytes[] data)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
  'error Blocked(address user)',
])

describe('describeAbi', () => {
  it('lists each item with its selector', () => {
    const s = describeAbi(abi)
    expect(s.functions[0]).toEqual({ signature: 'transfer(address,uint256)', selector: '0xa9059cbb' })
    expect(s.functions[1].signature).toBe('makeCalls(address[],bytes[])')
    expect(s.events[0].selector).toBe('0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef')
    expect(s.errors[0].signature).toBe('Blocked(address)')
    expect(s.errors[0].selector).toMatch(/^0x[0-9a-f]{8}$/)
  })

  it('skips items it cannot hash instead of throwing', () => {
    const bad = [{ type: 'function', name: 'f' }, { type: 'event', name: 'E' }, { type: 'error', name: 'X' }] as never
    expect(describeAbi(bad)).toEqual({ functions: [], events: [], errors: [] })
  })
})

describe('matchesQuery', () => {
  const s = describeAbi(abi)
  it('matches by address, name or selector, and everything for an empty query', () => {
    expect(matchesQuery('', '0xAb', s)).toBe(true)
    expect(matchesQuery('0xab', '0xAB00', undefined)).toBe(true)
    expect(matchesQuery('makecalls', '0x01', s)).toBe(true)
    expect(matchesQuery('0xa9059cbb', '0x01', s)).toBe(true)
    expect(matchesQuery('0xa9059c', '0x01', s)).toBe(true)
    expect(matchesQuery('nothing', '0x01', s)).toBe(false)
  })
})
