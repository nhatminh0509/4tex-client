import { size, type Abi, type AbiParameter, type Hex } from 'viem'
import { decodeCall } from './decode'

// Every `bytes` value under a parameter, at any depth: a `bytes` itself, the elements of a `bytes[]`, and the
// `bytes` fields of the tuples in a `tuple[]` (the calls of a batch).
function bytesIn(type: string, components: readonly AbiParameter[] | undefined, value: unknown, out: Hex[]) {
  if (type === 'bytes') {
    if (typeof value === 'string' && value.startsWith('0x')) out.push(value as Hex)
    return
  }
  if (type.endsWith('[]')) {
    if (Array.isArray(value)) for (const item of value) bytesIn(type.slice(0, -2), components, item, out)
    return
  }
  if (type === 'tuple' && components && value && typeof value === 'object') {
    components.forEach((c, i) => {
      const field = Array.isArray(value) ? value[i] : (value as Record<string, unknown>)[c.name ?? '']
      bytesIn(c.type, (c as { components?: readonly AbiParameter[] }).components, field, out)
    })
  }
}

/**
 * The calls inside a transaction's input (for example the `bytes` of a batch call), decoded with the first ABI
 * that knows the outer call. Empty when none of them decodes the input or the call carries no payloads.
 */
export function innerPayloads(input: Hex, abis: readonly (Abi | undefined)[]): Hex[] {
  for (const abi of abis) {
    if (!abi) continue
    const call = decodeCall(abi, input, 'user')
    if (!call) continue
    const out: Hex[] = []
    for (const param of call.params) bytesIn(param.type, param.components, param.value, out)
    return out.filter((payload) => size(payload) >= 4)
  }
  return []
}
