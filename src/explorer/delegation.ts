import { getAddress, size, sliceHex, zeroAddress, type Address, type Hex } from 'viem'

// EIP-7702: an account's code set to the delegation designator 0xef0100 followed by a contract's address. Calls to
// the account then run that contract's code on the account's own storage and balance. Delegating to the zero
// address clears the code, so an account is delegated exactly when its code is a designator.

const DESIGNATOR_PREFIX = '0xef0100'

/** The contract an account delegates to, or undefined when its code is not a delegation designator. */
export function delegateOf(code: Hex | undefined): Address | undefined {
  if (!code || size(code) !== 23 || !code.toLowerCase().startsWith(DESIGNATOR_PREFIX)) return undefined
  const delegate = getAddress(sliceHex(code, 3))
  return delegate === zeroAddress ? undefined : delegate
}

/** What an address's code says it is. */
export type CodeKind = { kind: 'account' } | { kind: 'delegated'; delegate: Address } | { kind: 'contract'; size: number }

export function codeKind(code: Hex | undefined): CodeKind {
  if (!code || code === '0x') return { kind: 'account' }
  const delegate = delegateOf(code)
  return delegate ? { kind: 'delegated', delegate } : { kind: 'contract', size: size(code) }
}
