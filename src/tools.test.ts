import { describe, expect, it } from 'vitest'
import { pageTitle, toolOf, TOOLS } from './tools'

describe('the explorer tool', () => {
  it('owns both the transaction and the address pages', () => {
    const explorer = TOOLS.find((t) => t.label === 'Explorer')
    expect(explorer).toBeDefined()
    expect(toolOf('tx')).toBe(explorer)
    expect(toolOf('address')).toBe(explorer)
    expect(TOOLS.filter((t) => t.label === 'Transaction' || t.label === 'Address')).toEqual([])
  })

  it('titles each page by what it shows', () => {
    expect(pageTitle('tx')).toBe('Transaction · 4tex')
    expect(pageTitle('address')).toBe('Address · 4tex')
    expect(pageTitle('decode')).toBe('Decode calldata or an event · 4tex')
    expect(pageTitle('home')).toBe('4tex')
  })
})
