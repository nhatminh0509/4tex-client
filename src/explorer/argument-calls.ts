import { encodeFunctionData, isHex, type AbiFunction, type AbiParameter, type Address, type Hex } from 'viem'
import { argTexts, parseArgs } from './abi-args'
import type { Decoded } from './decode'
import { looksLikeCalldata, siblingHints, type Hint } from './nested'
import { toParams } from './params'

// The calls carried by a function's arguments (a `makeCalls` or multicall payload): finding them in the texts typed
// in a form, and writing an edited one back, so a form can edit calldata that sits inside its arguments.

type Path = readonly (string | number)[]

export type ArgumentCall = {
  /** The argument that holds the payload, by position. */
  index: number
  /** Where the payload sits inside that argument: array positions and tuple fields. */
  path: Path
  /** How to name it: `callDatas_[0]`, `calls[1].callData`. */
  label: string
  data: Hex
  /** The contract the payload is most likely sent to. */
  target?: Address
}

function* payloads(value: unknown, type: string, components: readonly AbiParameter[] | undefined, hint: Hint, label: string, path: Path): Generator<Omit<ArgumentCall, 'index'>> {
  if (type.endsWith(']')) {
    if (!Array.isArray(value)) return
    const inner = type.slice(0, type.lastIndexOf('['))
    for (const [i, v] of value.entries()) yield* payloads(v, inner, components, Array.isArray(hint) ? hint[i] : hint, `${label}[${i}]`, [...path, i])
  } else if (type === 'tuple') {
    if (!value || typeof value !== 'object') return
    const fields = components ?? []
    const keys = fields.map((c, i) => (Array.isArray(value) ? i : c.name || String(i)))
    const params = toParams(fields, keys.map((k) => (value as Record<string | number, unknown>)[k]))
    const hints = siblingHints(params)
    for (const [i, p] of params.entries()) yield* payloads(p.value, p.type, p.components, hints[i], `${label}.${p.name}`, [...path, keys[i]])
  } else if (type === 'bytes' && isHex(value) && looksLikeCalldata(value)) {
    yield { path, label, data: value, target: typeof hint === 'string' ? hint : undefined }
  }
}

/**
 * The calldata-shaped payloads in the arguments typed in a form. Fields are read one by one, so one that is empty or
 * being typed does not hide the others.
 */
export function argumentCalls(inputs: readonly AbiParameter[], texts: readonly string[]): ArgumentCall[] {
  const values = inputs.map((input, i) => {
    try {
      return parseArgs([input], [texts[i] ?? ''])[0]
    } catch {
      return undefined
    }
  })
  const params = toParams(inputs, values)
  const hints = siblingHints(params)
  return params.flatMap((p, index) => [...payloads(p.value, p.type, p.components, hints[index], p.name, [])].map((call) => ({ index, ...call })))
}

function setAt(value: unknown, path: Path, next: unknown): unknown {
  if (path.length === 0) return next
  const [key, ...rest] = path
  if (Array.isArray(value)) return value.map((v, i) => (i === key ? setAt(v, rest, next) : v))
  const record = value as Record<string, unknown>
  return { ...record, [key]: setAt(record[key], rest, next) }
}

/** The form's texts with one payload replaced by `data`; the other arguments keep the text that was typed. */
export function replaceArgumentCall(inputs: readonly AbiParameter[], texts: readonly string[], call: ArgumentCall, data: Hex): string[] {
  const input = inputs[call.index]
  const [value] = parseArgs([input], [texts[call.index]])
  const [text] = argTexts([input], [setAt(value, call.path, data)])
  return texts.map((t, i) => (i === call.index ? text : t))
}

/** The function a decoded call names, enough of it to encode the call again. */
export const decodedFunction = (decoded: Decoded): AbiFunction => ({
  type: 'function', name: decoded.name, stateMutability: 'nonpayable', outputs: [],
  inputs: decoded.params.map((p) => ({ name: p.name, type: p.type, ...(p.components ? { components: p.components } : {}) })),
})

/** Calldata for `fn` from the texts typed for its arguments. Throws on the first bad one. */
export function encodeTexts(fn: AbiFunction, texts: readonly string[]): Hex {
  return encodeFunctionData({ abi: [fn], functionName: fn.name, args: parseArgs(fn.inputs, texts) } as Parameters<typeof encodeFunctionData>[0])
}

/**
 * The function and texts to edit a decoded call with; undefined when encoding them does not give back exactly `data`
 * (extra bytes after the arguments, say), since an edit would then silently change more than the edited value.
 */
export function editableCall(decoded: Decoded, data: Hex): { fn: AbiFunction; texts: string[] } | undefined {
  try {
    const fn = decodedFunction(decoded)
    const texts = argTexts(fn.inputs, decoded.params.map((p) => p.value))
    return encodeTexts(fn, texts).toLowerCase() === data.toLowerCase() ? { fn, texts } : undefined
  } catch {
    return undefined
  }
}
