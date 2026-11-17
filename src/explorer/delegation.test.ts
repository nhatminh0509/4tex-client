import { describe, expect, it } from 'vitest'
import { codeKind, delegateOf } from './delegation'

const DELEGATE = '0x63c0c19a282a1B52b07dD5a65b58948A07DAE32B'

describe('EIP-7702 delegation', () => {
  it('reads the delegate from a designator, in any letter case', () => {
    expect(delegateOf(`0xef0100${DELEGATE.slice(2).toLowerCase()}`)).toBe(DELEGATE)
    expect(delegateOf(`0xEF0100${DELEGATE.slice(2)}`)).toBe(DELEGATE)
  })

  it('is not a delegation for other code, a wrong length, or the zero address', () => {
    expect(delegateOf(undefined)).toBeUndefined()
    expect(delegateOf('0x')).toBeUndefined()
    expect(delegateOf('0x6080604052')).toBeUndefined()
    expect(delegateOf(`0xef0100${DELEGATE.slice(2)}00`)).toBeUndefined()
    expect(delegateOf(`0xef0100${'00'.repeat(20)}`)).toBeUndefined()
  })

  it('tells an account, a delegated account and a contract apart', () => {
    expect(codeKind(undefined)).toEqual({ kind: 'account' })
    expect(codeKind('0x')).toEqual({ kind: 'account' })
    expect(codeKind(`0xef0100${DELEGATE.slice(2)}`)).toEqual({ kind: 'delegated', delegate: DELEGATE })
    expect(codeKind('0x6080604052')).toEqual({ kind: 'contract', size: 5 })
  })
})
