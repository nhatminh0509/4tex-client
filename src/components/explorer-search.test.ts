import { describe, expect, it } from 'vitest'
import { parseExplorerQuery } from './explorer-search'

const HASH = `0x${'ab'.repeat(32)}`
const ADDRESS = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'

describe('parseExplorerQuery', () => {
  it('opens a transaction for a 32-byte hash', () => {
    expect(parseExplorerQuery(` ${HASH.toUpperCase().replace('0X', '0x')} `)).toEqual({ view: 'tx', hash: HASH })
  })

  it('opens an address for a 20-byte address in any letter case', () => {
    expect(parseExplorerQuery(ADDRESS.toLowerCase())).toEqual({ view: 'address', address: ADDRESS })
  })

  it('opens nothing for anything else', () => {
    expect(parseExplorerQuery('')).toBeUndefined()
    expect(parseExplorerQuery('0x1234')).toBeUndefined()
    expect(parseExplorerQuery('vitalik.eth')).toBeUndefined()
  })
})
