import { getContractAddress, isAddress, isHex, keccak256, pad, size, stringToHex, type Address, type Hex } from 'viem'

/** The CREATE2 Deployer Proxy that Foundry and most deploy scripts use, at the same address on every chain. */
export const CREATE2_DEPLOYER: Address = '0x4e59b44847b379578588920cA78FbF26c0B4956C'

const addressOf = (text: string): Address => {
  const value = text.trim()
  if (!isAddress(value, { strict: false })) throw new Error('The deployer is not an address.')
  return value as Address
}

/** The address a contract gets when `deployer` creates it with CREATE at `nonce` (its transaction count, or a contract's own nonce). */
export function createAddress(deployer: string, nonce: string): Address {
  const n = nonce.trim()
  if (!/^\d+$/.test(n)) throw new Error('The nonce is a whole number.')
  return getContractAddress({ opcode: 'CREATE', from: addressOf(deployer), nonce: BigInt(n) })
}

/**
 * The 32-byte salt for a salt typed as hex (up to 32 bytes, padded on the left as a number would be) or as any other
 * text, which is hashed with keccak256 the way scripts often derive a salt from a name.
 */
export function saltOf(text: string): { salt: Hex; hashed: boolean } {
  const value = text.trim()
  if (isHex(value) && value.length % 2 === 0 && size(value) <= 32) return { salt: pad(value, { size: 32 }), hashed: false }
  return { salt: keccak256(stringToHex(value)), hashed: true }
}

/** The hash of the creation code: given directly, or computed from the code itself. */
export function initCodeHashOf(code: string): Hex {
  const value = code.trim()
  if (!isHex(value) || value.length % 2 !== 0) throw new Error('The init code is 0x hex with an even number of digits.')
  // A 32-byte value is taken as the hash itself; creation code is never that short.
  return size(value) === 32 ? value : keccak256(value)
}

/** The address a contract gets when `deployer` creates it with CREATE2 from a salt and its creation code (or the code's hash). */
export function create2Address(deployer: string, salt: string, initCode: string): Address {
  return getContractAddress({ opcode: 'CREATE2', from: addressOf(deployer), salt: saltOf(salt).salt, bytecodeHash: initCodeHashOf(initCode) })
}
