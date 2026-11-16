import { describe, expect, it } from 'vitest'
import { parseAbiSnapshot, parseRows } from './address-book-sheet'

const A = '0x00000000000000000000000000000000000000aa'

describe('address book sheet rows', () => {
  it('keeps the rows of the right shape, lowercased, with their label, color and networks', () => {
    const rows = parseRows({
      rows: [
        { address: A.toUpperCase().replace('0X', '0x'), label: '  Treasury ', slot: 2, chains: [1, 1, 8453] },
        { address: A, slot: 0 },
      ],
    })
    expect(rows).toEqual([
      { address: A, label: 'Treasury', slot: 2, chains: [1, 8453] },
      { address: A, slot: 0 },
    ])
  })

  it('drops rows with a bad address, no label and no color, or a bad color or network list', () => {
    const rows = parseRows({
      rows: [
        { address: '0x123', label: 'short' },
        { address: A },
        { address: A, label: 'x', slot: -1, chains: ['1'] },
        null,
      ],
    })
    expect(rows).toEqual([{ address: A, label: 'x' }])
  })

  it('throws with the sheet error when the answer is an error', () => {
    expect(() => parseRows({ error: 'unauthorized' })).toThrow('unauthorized')
    expect(() => parseRows(undefined)).toThrow()
  })
})

describe('ABI library sheet rows', () => {
  it('keeps the ABI and binding rows of the right shape, lowercasing the addresses', () => {
    const snap = parseAbiSnapshot({
      abis: [{ id: 'a1', name: 'Router', abi: '[]' }, { id: '', abi: '[]' }, { id: 'a2', abi: 5 }],
      bindings: [
        { chainId: 1, address: A.toUpperCase().replace('0X', '0x'), abiId: 'a1' },
        { chainId: 0, address: A, abiId: 'a1' },
        { chainId: 1, address: A, abiId: '' },
      ],
    })
    expect(snap).toEqual({
      abis: [{ id: 'a1', name: 'Router', abi: '[]' }],
      bindings: [{ chainId: 1, address: A, abiId: 'a1' }],
    })
  })

  it('throws with the sheet error when the library answer is an error', () => {
    expect(() => parseAbiSnapshot({ error: 'This ABI is too large for one cell of the shared sheet.' })).toThrow('too large')
  })
})
