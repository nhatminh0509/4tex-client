import { beforeEach, describe, expect, it } from 'vitest'
import { INPUTS_LIMIT, inputsKey, loadFunctionInputs, saveFunctionInputs, withInputs } from './function-inputs'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  })
})

const key = inputsKey(1, '0xAbC0000000000000000000000000000000000001', 'transfer(address,uint256)')

describe('function inputs', () => {
  it('keys by chain, lowercased address and signature', () => {
    expect(key).toBe('1:0xabc0000000000000000000000000000000000001:transfer(address,uint256)')
  })

  it('saves and loads what was typed', () => {
    saveFunctionInputs(key, { texts: ['0x1', '5'], value: '0.1', from: '0x2' })
    expect(loadFunctionInputs(key, 2)).toEqual({ texts: ['0x1', '5'], value: '0.1', from: '0x2' })
  })

  it('ignores a saved input whose argument count no longer matches', () => {
    saveFunctionInputs(key, { texts: ['0x1', '5'], value: '', from: '' })
    expect(loadFunctionInputs(key, 3)).toBeUndefined()
  })

  it('forgets a form that was cleared', () => {
    saveFunctionInputs(key, { texts: ['0x1', ''], value: '', from: '' })
    saveFunctionInputs(key, { texts: ['', ' '], value: '', from: '' })
    expect(loadFunctionInputs(key, 2)).toBeUndefined()
  })

  it('keeps the newest entries first, up to the limit', () => {
    let list = withInputs([], 'old', { texts: ['1'], value: '', from: '' })
    for (let i = 0; i < INPUTS_LIMIT; i++) list = withInputs(list, `k${i}`, { texts: ['x'], value: '', from: '' })
    expect(list).toHaveLength(INPUTS_LIMIT)
    expect(list[0].key).toBe(`k${INPUTS_LIMIT - 1}`)
    expect(list.some((e) => e.key === 'old')).toBe(false)
  })

  it('reads nothing from damaged storage', () => {
    store.set('4tex:contract-function-inputs', '{not json')
    expect(loadFunctionInputs(key, 2)).toBeUndefined()
  })
})
