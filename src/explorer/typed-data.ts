import { hashDomain, hashStruct, hashTypedData, keccak256, toHex, type Hex, type TypedDataDefinition } from 'viem'
import { encodeType, normalizeStruct, type TypedField, type TypedTypes } from './eip712-types'

// EIP-712 typed data as pasted JSON: parsing it into values viem can hash and sign, and the hashes a contract computes
// from it.

/** The fields of an EIP-712 domain, in the order the standard lists them. */
const DOMAIN_FIELDS: readonly TypedField[] = [
  { name: 'name', type: 'string' },
  { name: 'version', type: 'string' },
  { name: 'chainId', type: 'uint256' },
  { name: 'verifyingContract', type: 'address' },
  { name: 'salt', type: 'bytes32' },
]

/** An EIP-712 domain with any of its five fields. */
export type Eip712Domain = { name?: string; version?: string; chainId?: number | bigint; verifyingContract?: `0x${string}`; salt?: Hex }

/** Typed data checked and converted, ready to hash or sign. `types` always holds `EIP712Domain`. */
export type TypedData = { domain: Eip712Domain; types: TypedTypes; primaryType: string; message: Record<string, unknown> }

/** The `EIP712Domain` type of a domain: the fields it has, in the standard order. */
export const domainType = (domain: Eip712Domain): TypedField[] =>
  DOMAIN_FIELDS.filter((f) => domain[f.name as keyof Eip712Domain] !== undefined)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** Typed data as JSON, as shown in the editor: integers as digit strings. */
export const typedDataJson = (data: unknown): string =>
  JSON.stringify(data, (_key, v) => (typeof v === 'bigint' ? v.toString() : v), 2)

/**
 * Typed data from pasted JSON (as `eth_signTypedData_v4` takes it). Checks the shape and every value against its type;
 * `EIP712Domain` is derived from the domain when the JSON leaves it out. Throws with what is wrong.
 */
export function parseTypedData(text: string): TypedData {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (e) {
    throw new Error(`Invalid JSON: ${(e as Error).message}`)
  }
  return toTypedData(raw)
}

/**
 * Typed data from an object shaped like `eth_signTypedData_v4`'s argument, with values that may be typed as text.
 * Checks the shape and every value against its type; `EIP712Domain` is derived from the domain when left out.
 * Throws with what is wrong.
 */
export function toTypedData(raw: unknown): TypedData {
  if (!isRecord(raw)) throw new Error('Expected a JSON object with domain, types, primaryType and message.')
  const { domain, types, primaryType, message } = raw
  if (!isRecord(domain)) throw new Error('"domain" must be an object.')
  if (!isRecord(types)) throw new Error('"types" must be an object of struct types.')
  if (typeof primaryType !== 'string' || !primaryType) throw new Error('"primaryType" must name one of the types.')
  for (const [name, fields] of Object.entries(types)) {
    if (!Array.isArray(fields) || !fields.every((f) => isRecord(f) && typeof f.name === 'string' && typeof f.type === 'string'))
      throw new Error(`types.${name} must be a list of { "name", "type" }.`)
  }
  const unknownKey = Object.keys(domain).find((k) => !DOMAIN_FIELDS.some((f) => f.name === k))
  if (unknownKey) throw new Error(`"domain.${unknownKey}" is not an EIP-712 domain field.`)
  const struct = types as TypedTypes
  const domainFields = struct.EIP712Domain ?? domainType(domain as Eip712Domain)
  const allTypes: TypedTypes = { ...struct, EIP712Domain: domainFields }
  const normalDomain = normalizeStruct(allTypes, 'EIP712Domain', domain) as Eip712Domain
  // Wallets compare the domain's chain id with their own as a number; a bigint would reach them as a string.
  if (typeof normalDomain.chainId === 'bigint' && normalDomain.chainId <= BigInt(Number.MAX_SAFE_INTEGER)) normalDomain.chainId = Number(normalDomain.chainId)
  if (primaryType !== 'EIP712Domain' && !struct[primaryType]) throw new Error(`"primaryType" ${primaryType} is not in types.`)
  if (primaryType !== 'EIP712Domain' && !isRecord(message)) throw new Error('"message" must be an object.')
  const normalMessage = primaryType === 'EIP712Domain' ? {} : normalizeStruct(allTypes, primaryType, message)
  return { domain: normalDomain, types: allTypes, primaryType, message: normalMessage }
}

/** Typed data as viem's sign, hash and verify functions take it. */
export const viemTypedData = (data: TypedData) => data as unknown as TypedDataDefinition

/** The hashes of typed data: the struct's encodeType and type hash, the domain separator, the struct hash and the digest that is signed. */
export type TypedDataHashes = { encodeType?: string; typeHash?: Hex; domainSeparator: Hex; structHash?: Hex; digest: Hex }

export function typedDataHashes(data: TypedData): TypedDataHashes {
  const domainSeparator = hashDomain({ domain: data.domain as never, types: data.types as never })
  const digest = hashTypedData(viemTypedData(data))
  if (data.primaryType === 'EIP712Domain') return { domainSeparator, digest }
  const type = encodeType(data.types, data.primaryType)
  return {
    encodeType: type,
    typeHash: keccak256(toHex(type)),
    domainSeparator,
    structHash: hashStruct({ data: data.message, primaryType: data.primaryType, types: data.types } as never),
    digest,
  }
}
