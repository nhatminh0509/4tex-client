import { getAddress, isAddress, isHex, parseEther, size, type AbiParameter } from 'viem'

// Turns what the user typed into a function's argument fields into the values viem encodes. Scalars are typed as
// text; arrays and tuples are typed as JSON (an array, or an object by component name for a tuple), with their
// elements written the same way as the scalars (numbers may be JSON numbers or strings).

const INT = /^(u?)int(\d*)$/
const BYTES_N = /^bytes(\d+)$/
const ARRAY = /^(.*)\[(\d*)\]$/

function fail(param: AbiParameter, message: string): never {
  throw new Error(`${param.name || param.type}: ${message}`)
}

/** An integer from decimal or 0x hex text, or from a JSON number that is an exact integer. */
function toBigInt(param: AbiParameter, value: unknown): bigint {
  if (typeof value === 'bigint') return value
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) fail(param, 'write large or fractional numbers as a string of digits.')
    return BigInt(value)
  }
  if (typeof value !== 'string') fail(param, 'expected an integer.')
  const text = value.trim().replace(/_/g, '')
  if (/^-?\d+$/.test(text) || /^0x[0-9a-f]+$/i.test(text)) return BigInt(text)
  fail(param, `"${value}" is not an integer (use digits or 0x hex).`)
}

function coerceScalar(param: AbiParameter, type: string, value: unknown): unknown {
  if (type === 'address') {
    const text = typeof value === 'string' ? value.trim() : ''
    if (!isAddress(text, { strict: false })) fail(param, 'expected a 0x address of 40 hex characters.')
    return getAddress(text)
  }
  if (type === 'bool') {
    if (typeof value === 'boolean') return value
    const text = String(value).trim().toLowerCase()
    if (text === 'true' || text === '1') return true
    if (text === 'false' || text === '0') return false
    fail(param, 'expected true or false.')
  }
  if (type === 'string') return typeof value === 'string' ? value : JSON.stringify(value)
  const int = INT.exec(type)
  if (int) {
    const n = toBigInt(param, value)
    const bits = BigInt(int[2] || 256)
    const [min, max] = int[1] ? [0n, 2n ** bits - 1n] : [-(2n ** (bits - 1n)), 2n ** (bits - 1n) - 1n]
    if (n < min || n > max) fail(param, `out of range for ${type}.`)
    return n
  }
  if (type === 'bytes' || BYTES_N.test(type)) {
    const text = typeof value === 'string' ? value.trim() : ''
    if (!isHex(text)) fail(param, 'expected 0x hex.')
    if (text.length % 2 !== 0) fail(param, 'hex must have an even number of digits.')
    const n = BYTES_N.exec(type)?.[1]
    if (n && size(text) !== Number(n)) fail(param, `expected exactly ${n} bytes, got ${size(text)}.`)
    return text
  }
  fail(param, `type ${type} is not supported.`)
}

function parseJson(param: AbiParameter, value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    fail(param, 'expected JSON, for example ["0x…", "1"] for an array.')
  }
}

function coerce(param: AbiParameter, type: string, value: unknown): unknown {
  const array = ARRAY.exec(type)
  if (array) {
    const list = parseJson(param, value)
    if (!Array.isArray(list)) fail(param, 'expected a JSON array.')
    if (array[2] && list.length !== Number(array[2])) fail(param, `expected ${array[2]} elements, got ${list.length}.`)
    return list.map((item) => coerce(param, array[1], item))
  }
  if (type === 'tuple') {
    const components = 'components' in param ? (param.components as readonly AbiParameter[]) : []
    const data = parseJson(param, value)
    if (Array.isArray(data)) {
      if (data.length !== components.length) fail(param, `expected ${components.length} fields, got ${data.length}.`)
      return components.map((c, i) => coerce(c, c.type, data[i]))
    }
    if (!data || typeof data !== 'object') fail(param, 'expected a JSON array or object.')
    const record = data as Record<string, unknown>
    return Object.fromEntries(components.map((c, i) => {
      const key = c.name || String(i)
      if (!(key in record)) fail(param, `missing field "${key}".`)
      return [key, coerce(c, c.type, record[key])]
    }))
  }
  return coerceScalar(param, type, value)
}

/** The argument values for a function's inputs from the texts typed for them, in order. Throws on the first bad one. */
export function parseArgs(inputs: readonly AbiParameter[], texts: readonly string[]): unknown[] {
  return inputs.map((param, i) => coerce(param, param.type, texts[i] ?? ''))
}

/**
 * The texts that `parseArgs` reads back as these values: the inverse of parseArgs, used to fill a function's form
 * from decoded calldata. Arrays and tuples become JSON, with integers written as digit strings.
 */
export function argTexts(inputs: readonly AbiParameter[], args: readonly unknown[]): string[] {
  const text = (value: unknown) => (typeof value === 'bigint' ? value.toString() : JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? v.toString() : v)))
  return inputs.map((param, i) => {
    const value = args[i]
    if (ARRAY.test(param.type) || param.type === 'tuple') return text(value)
    return typeof value === 'string' ? value : String(value)
  })
}

/** A native amount typed in ether units ("0.5"), as wei; empty is zero. */
export function parseNativeAmount(text: string): bigint {
  const value = text.trim()
  if (!value) return 0n
  if (!/^\d*\.?\d+$|^\d+\.$/.test(value)) throw new Error(`"${text}" is not an amount (use digits and one dot).`)
  return parseEther(value)
}

/** A short hint of how to type a parameter, for the placeholder of its field. */
export function placeholderFor(param: AbiParameter): string {
  const { type } = param
  if (ARRAY.test(type)) return `JSON array, e.g. ${type.startsWith('address') ? '["0x…"]' : type.startsWith('tuple') ? '[[…]]' : '["1", "2"]'}`
  if (type === 'tuple') return 'JSON, e.g. ["0x…", "1"] or {"field": …}'
  if (type === 'address') return '0x…'
  if (type === 'bool') return 'true or false'
  if (INT.test(type)) return `${type} (digits or 0x hex)`
  if (type === 'bytes' || BYTES_N.test(type)) return '0x…'
  return type
}
