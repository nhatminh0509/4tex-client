import { describe, expect, it } from 'vitest'
import { pageSeo, TOOL_GROUPS, toolOf, TOOLS } from './tools'

describe('the explorer tool', () => {
  it('owns both the transaction and the address pages', () => {
    const explorer = TOOLS.find((t) => t.label === 'Explorer')
    expect(explorer).toBeDefined()
    expect(toolOf('tx')).toBe(explorer)
    expect(toolOf('address')).toBe(explorer)
    expect(TOOLS.filter((t) => t.label === 'Transaction' || t.label === 'Address')).toEqual([])
  })

  it('titles each page by what it shows', () => {
    expect(pageSeo('tx').title).toBe('Transaction · 4tex')
    expect(pageSeo('address').title).toBe('Address · 4tex')
    expect(pageSeo('decode').title).toBe('Decode calldata or an event · 4tex')
    expect(pageSeo('home').title).toBe('4tex')
  })
})

describe('the header menus', () => {
  it('puts every grouped tool in a menu that exists', () => {
    const ids = TOOL_GROUPS.map((g) => g.id)
    for (const tool of TOOLS) if (tool.group) expect(ids).toContain(tool.group)
  })

  it('lists Smart swap as its own tool, opening on the current network', () => {
    const tool = TOOLS.find((t) => t.view === 'smart-swap')
    expect(tool?.label).toBe('Smart swap')
    expect(tool?.href(8453)).toBe('#/smart-swap?chain=8453')
  })

  it('lists each tool once', () => {
    const views = TOOLS.map((t) => t.view)
    expect(new Set(views).size).toBe(views.length)
  })

  it('leaves no menu empty', () => {
    for (const group of TOOL_GROUPS) expect(TOOLS.some((t) => t.group === group.id)).toBe(true)
  })
})
