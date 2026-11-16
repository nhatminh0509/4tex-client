import { describe, expect, it } from 'vitest'
import { ADDR_ATTR, addrKey, addressAt, hotRule } from './address-highlight'

const A = '0x00000000000000000000000000000000000000aa'

describe('hotRule', () => {
  it('targets every element for the address, and nothing for a value that is not an address', () => {
    expect(hotRule(A)).toContain(`[${ADDR_ATTR}="${A}"] .addr-text`)
    expect(hotRule(A)).toContain(`[${ADDR_ATTR}="${A}"]:not(.addr)`)
    expect(hotRule(A)).toContain('var(--addr-c,var(--accent))')
    expect(hotRule(undefined)).toBe('')
    expect(hotRule('0xAA')).toBe('')
    expect(hotRule(A.toUpperCase())).toBe('') // keys are lowercase
    expect(hotRule(`${A}"]{}*{display:none`)).toBe('') // cannot be used to inject CSS
  })

  it('underlines and colors the text, with no outline, border, background or shadow', () => {
    const rule = hotRule(A)
    expect(rule).toContain('text-decoration:underline')
    for (const box of ['outline', 'border', 'background', 'box-shadow', 'padding', 'margin']) expect(rule).not.toContain(box)
  })
})

describe('addrKey', () => {
  it('lowercases, so every spelling of an address is the same key', () => {
    expect(addrKey('0x00000000000000000000000000000000000000AA')).toBe(A)
  })
})

describe('addressAt', () => {
  const fakeEl = (value: string | null) => ({
    closest: () => (value === null ? null : { getAttribute: () => value }),
  }) as unknown as EventTarget

  it('reads the address of the element under the pointer or an ancestor, and ignores anything else', () => {
    expect(addressAt(fakeEl(A))).toBe(A)
    expect(addressAt(fakeEl(null))).toBeUndefined()
    expect(addressAt(fakeEl('not-an-address'))).toBeUndefined()
    expect(addressAt(null)).toBeUndefined()
    expect(addressAt({} as EventTarget)).toBeUndefined()
  })
})
