import type { TypedField, TypedTypes } from './eip712-types'

// EIP-712 struct types typed by hand, in whichever form is at hand: Solidity structs copied from a contract, an
// encodeType string (or the TYPEHASH line that holds one), JSON `types`, or whole typed data JSON. The form is detected
// from the text.

export type TypesFormat = 'solidity' | 'encodeType' | 'json' | 'typedData'

/** Types read from the text, with the primary type and the domain and message when whole typed data was pasted. */
export type TypesInput = {
  format: TypesFormat
  types: TypedTypes
  primaryType?: string
  domain?: Record<string, unknown>
  message?: Record<string, unknown>
}

const ARRAY_SUFFIX = /(\[\d*\])+$/
const ELEMENTARY = /^(address|bool|string|bytes([1-9]|[12]\d|3[0-2])?|u?int(8|16|24|32|40|48|56|64|72|80|88|96|104|112|120|128|136|144|152|160|168|176|184|192|200|208|216|224|232|240|248|256)?)$/
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const baseType = (type: string) => type.replace(ARRAY_SUFFIX, '')

/** A Solidity type as EIP-712 writes it: `uint` → `uint256`, `IExchange.Fee[]` → `Fee[]`, `address payable` → `address`. */
function canonicalType(type: string): string {
  const suffix = ARRAY_SUFFIX.exec(type.replace(/\s+/g, ''))?.[0] ?? ''
  let base = baseType(type.replace(/\s+/g, ' ').trim()).replace(/\s*payable$/, '')
  base = base.split('.').pop() ?? base
  if (base === 'uint') base = 'uint256'
  if (base === 'int') base = 'int256'
  if (base === 'byte') base = 'bytes1'
  return `${base}${suffix}`
}

function field(text: string, where: string): TypedField {
  const match = /^(.+?)\s+([A-Za-z_$][\w$]*)$/.exec(text.trim())
  if (!match) throw new Error(`${where}: "${text.trim()}" is not "type name".`)
  return { type: canonicalType(match[1]), name: match[2] }
}

function fromSolidity(text: string): TypedTypes {
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  const types: Record<string, TypedField[]> = {}
  for (const m of code.matchAll(/struct\s+([A-Za-z_$][\w$]*)\s*\{([^}]*)\}/g)) {
    types[m[1]] = m[2].split(';').filter((f) => f.trim()).map((f) => field(f, m[1]))
  }
  return types
}

function fromEncodeType(text: string): TypedTypes {
  // A TYPEHASH line keeps the string in quotes: keccak256("Order(address maker,…)").
  const quoted = /["']([^"']+)["']/.exec(text)?.[1]
  const value = (quoted ?? text).replace(/\s*,\s*/g, ',').trim()
  const types: Record<string, TypedField[]> = {}
  const re = /([A-Za-z_$][\w$]*)\(([^()]*)\)/y
  let end = 0
  for (let m = re.exec(value); m; m = re.exec(value)) {
    const name = m[1]
    types[name] = m[2] ? m[2].split(',').map((f) => field(f, name)) : []
    while (/\s/.test(value[re.lastIndex] ?? '')) re.lastIndex++
    end = re.lastIndex
  }
  if (end !== value.length || Object.keys(types).length === 0)
    throw new Error('Not an encodeType string such as Order(address maker,uint256 amount).')
  return types
}

function checkJsonTypes(types: Record<string, unknown>): TypedTypes {
  for (const [name, fields] of Object.entries(types)) {
    if (!Array.isArray(fields) || !fields.every((f) => isRecord(f) && typeof f.name === 'string' && typeof f.type === 'string'))
      throw new Error(`types.${name} must be a list of { "name", "type" }.`)
  }
  return types as TypedTypes
}

/**
 * A JavaScript object literal as copied from code, read as JSON: unquoted keys, single-quoted strings, trailing commas,
 * and a leading `types:` or `const typedData =` are accepted.
 */
export function looseJson(text: string): unknown {
  let value = text.trim().replace(/[;,]\s*$/, '')
  value = value.replace(/^(?:export\s+)?(?:const|let|var)\s+[\w$]+(?:\s*:\s*[\w$.<>[\]]+)?\s*=\s*/, '')
  if (/^[A-Za-z_$][\w$]*\s*:/.test(value)) value = `{${value}}`
  let out = ''
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]
    if (ch === '"' || ch === "'" || ch === '`') {
      // Copy a string, re-quoted with double quotes.
      let str = ''
      for (i++; i < value.length && value[i] !== ch; i++) {
        if (value[i] === '\\' && i + 1 < value.length) str += value[i] + value[++i]
        else str += value[i] === '"' ? '\\"' : value[i]
      }
      out += `"${str.replace(/\\'/g, "'")}"`
      continue
    }
    if (ch === '/' && value[i + 1] === '/') {
      while (i < value.length && value[i] !== '\n') i++
      continue
    }
    out += ch
  }
  const json = out
    .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
    .replace(/,(\s*[}\]])/g, '$1')
  return JSON.parse(json)
}

function detect(text: string): TypesInput {
  const value = text.trim()
  if (value.startsWith('{') || /^(?:export\s+)?(?:const|let|var)\s|^[A-Za-z_$][\w$]*\s*:\s*[{[]/.test(value)) {
    let raw: unknown
    try {
      raw = looseJson(value)
    } catch (e) {
      throw new Error(`Invalid JSON: ${(e as Error).message}`)
    }
    if (!isRecord(raw)) throw new Error('Expected a JSON object.')
    if (isRecord(raw.types)) {
      return {
        format: 'typedData',
        types: checkJsonTypes(raw.types),
        primaryType: typeof raw.primaryType === 'string' ? raw.primaryType : undefined,
        domain: isRecord(raw.domain) ? raw.domain : undefined,
        message: isRecord(raw.message) ? raw.message : undefined,
      }
    }
    return { format: 'json', types: checkJsonTypes(raw) }
  }
  if (/\bstruct\s+[A-Za-z_$]/.test(value)) return { format: 'solidity', types: fromSolidity(value) }
  return { format: 'encodeType', types: fromEncodeType(value) }
}

/**
 * The struct types in the text, in any of the supported forms. `EIP712Domain` is dropped: the domain is filled
 * separately. Throws when the text is not one of the forms, or names a type it does not define.
 */
export function parseTypesInput(text: string): TypesInput {
  const input = detect(text)
  const { EIP712Domain: _, ...types } = input.types
  if (Object.keys(types).length === 0) throw new Error('No struct type found.')
  for (const [name, fields] of Object.entries(types)) {
    if (!IDENTIFIER.test(name)) throw new Error(`"${name}" is not a valid type name.`)
    for (const f of fields) {
      const base = baseType(f.type)
      if (!ELEMENTARY.test(base) && !types[base]) throw new Error(`${name}.${f.name}: unknown type ${base}.`)
    }
  }
  // A struct cannot hold itself other than through an array: it would have no end.
  const visit = (name: string, trail: string[]) => {
    for (const f of types[name] ?? []) {
      if (ARRAY_SUFFIX.test(f.type) || !types[f.type]) continue
      if (trail.includes(f.type)) throw new Error(`${f.type} contains itself through ${[...trail, f.type].join(' → ')}.`)
      visit(f.type, [...trail, f.type])
    }
  }
  for (const name of Object.keys(types)) visit(name, [name])
  const primaryType = input.primaryType && types[input.primaryType] ? input.primaryType : undefined
  return { ...input, types, primaryType }
}

/** The types no other type uses, in order: the likely primary types. Falls back to every type when all are used. */
export function rootTypes(types: TypedTypes): string[] {
  const used = new Set(Object.values(types).flatMap((fields) => fields.map((f) => baseType(f.type))))
  const roots = Object.keys(types).filter((name) => !used.has(name))
  return roots.length ? roots : Object.keys(types)
}

/** The field values of a form, keyed by their path (`fee.bps`). Arrays are typed as one JSON text. */
export type FieldValues = Record<string, string>

/** A message from the values typed in its form: nested objects for structs, parsed JSON for arrays, text otherwise. */
export function messageFromValues(types: TypedTypes, typeName: string, values: FieldValues, path = ''): Record<string, unknown> {
  return Object.fromEntries((types[typeName] ?? []).map((f) => {
    const key = path ? `${path}.${f.name}` : f.name
    const text = values[key] ?? ''
    if (ARRAY_SUFFIX.test(f.type)) {
      try {
        return [f.name, text.trim() ? JSON.parse(text) : []]
      } catch {
        return [f.name, text]
      }
    }
    if (types[f.type]) return [f.name, messageFromValues(types, f.type, values, key)]
    return [f.name, text.trim()]
  }))
}

/** The form values of a message: the inverse of messageFromValues, used to fill the form from pasted typed data. */
export function valuesFromMessage(types: TypedTypes, typeName: string, message: Record<string, unknown>, path = ''): FieldValues {
  const out: FieldValues = {}
  for (const f of types[typeName] ?? []) {
    const key = path ? `${path}.${f.name}` : f.name
    const value = message[f.name]
    if (value === undefined) continue
    if (ARRAY_SUFFIX.test(f.type)) out[key] = JSON.stringify(value)
    else if (types[f.type] && isRecord(value)) Object.assign(out, valuesFromMessage(types, f.type, value, key))
    else out[key] = typeof value === 'string' ? value : JSON.stringify(value)
  }
  return out
}
