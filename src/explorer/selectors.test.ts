import { describe, expect, it } from 'vitest'
import { parseAbi } from 'viem'
import { itemSelector } from './selectors'

const abi = parseAbi(['function transfer(address to, uint256 amount) returns (bool)', 'event Transfer(address indexed from, address indexed to, uint256 value)', 'error Blocked(address user)', 'constructor()'])

describe('itemSelector', () => {
  it('gives the 4-byte selector of a function or an error and the topic0 of an event, in lowercase', () => {
    expect(itemSelector(abi[0])).toBe('0xa9059cbb')
    expect(itemSelector(abi[1])).toBe('0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef')
    expect(itemSelector(abi[2])).toMatch(/^0x[0-9a-f]{8}$/)
  })

  it('gives nothing for other items or an item that cannot be hashed', () => {
    expect(itemSelector(abi[3])).toBeUndefined()
    expect(itemSelector({ type: 'function', name: 'f' } as never)).toBeUndefined()
  })
})
