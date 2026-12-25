import type { AbiParameter } from 'viem'
import { parseArgs } from './abi-args'

// EIP-712 struct types: the encodeType string a contract hashes, an empty message to fill in, and the conversion of
// typed values for hashing.

/** One field of an EIP-712 struct: a name and a type, which may name another struct (`Fee`, `Fee[]`). */
export type TypedField = { name: string; type: string }
/** EIP-712 struct types by name, as `types` in typed data. */
export type TypedTypes = Record<string, readonly TypedField[]>

const ARRAY_SUFFIX = /(\[\d*\])+$/

/** The type without its array suffixes: `Fee[2][]` → `Fee`. */
const baseType = (type: string) => type.replace(ARRAY_SUFFIX, '')
const arraySuffix = (type: string) => ARRAY_SUFFIX.exec(type)?.[0] ?? ''

/** The names of the structs a struct uses, directly or through other structs, without itself. */
function dependencies(types: TypedTypes, primaryType: string): string[] {
  const found = new Set<string>()
  const visit = (name: string) => {
    for (const field of types[name] ?? []) {
      const base = baseType(field.type)
      if (types[base] && base !== primaryType && !found.has(base)) {
        found.add(base)
        visit(base)
      }
    }
  }
  visit(primaryType)
  return [...found]
}

/**
 * The EIP-712 `encodeType` of a struct: the struct first, then the structs it uses sorted by name, e.g.
 * `Order(address maker,Fee fee)Fee(uint16 bps,address to)`. Its keccak256 is the struct's type hash.
 */
export function encodeType(types: TypedTypes, primaryType: string): string {
  if (!types[primaryType]) throw new Error(`No type named ${primaryType}.`)
  const one = (name: string) => `${name}(${types[name].map((f) => `${f.type} ${f.name}`).join(',')})`
  return [primaryType, ...dependencies(types, primaryType).sort()].map(one).join('')
}

/** A message with every field of a struct present and empty, in field order, to fill in. */
export function emptyMessage(types: TypedTypes, primaryType: string): Record<string, unknown> {
  return Object.fromEntries((types[primaryType] ?? []).map((field) => {
    const base = baseType(field.type)
    const value = arraySuffix(field.type) ? [] : types[base] ? emptyMessage(types, base) : base === 'bool' ? false : ''
    return [field.name, value]
  }))
}

/** The ABI parameter equivalent to an EIP-712 type, so values can be checked and converted like function arguments. */
function typeParam(types: TypedTypes, name: string, type: string): AbiParameter {
  const base = baseType(type)
  if (!types[base]) return { name, type }
  return { name, type: `tuple${arraySuffix(type)}`, components: types[base].map((f) => typeParam(types, f.name, f.type)) } as AbiParameter
}

/**
 * The fields of a struct as ABI parameters. A field whose struct contains itself has no ABI type; it is given as a
 * string, which nothing is read from.
 */
export function structParams(types: TypedTypes, typeName: string): AbiParameter[] {
  return (types[typeName] ?? []).map((field) => {
    try {
      return typeParam(types, field.name, field.type)
    } catch {
      return { name: field.name, type: 'string' }
    }
  })
}

/**
 * The values of a struct checked and converted for hashing: integers become bigints, addresses are checksummed, bytes
 * are checked for length. Numbers may be written as strings. Throws on the first bad field, naming it.
 */
export function normalizeStruct(types: TypedTypes, primaryType: string, value: unknown): Record<string, unknown> {
  return parseArgs([typeParam(types, primaryType, primaryType)], [value as string])[0] as Record<string, unknown>
}
