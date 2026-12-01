import { describe, expect, it } from 'vitest'
import { ensInput } from './ens'

describe('ensInput', () => {
  it('tells names from addresses, and normalizes names', () => {
    expect(ensInput('VitaLik.eth')).toEqual({ kind: 'name', name: 'vitalik.eth' })
    expect(ensInput('0xd8da6bf26964af9d7eed9e03e53415d37aa96045')).toEqual({ kind: 'address', address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' })
    expect(ensInput('  ')).toBeUndefined()
  })

  it('explains text that is neither', () => {
    expect(ensInput('vitalik')?.kind).toBe('invalid')
    expect(ensInput('bad name!.eth')?.kind).toBe('invalid')
  })
})
