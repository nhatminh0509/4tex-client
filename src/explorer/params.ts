import type { AbiParameter } from 'viem'

/** One decoded argument, ready to render. Tuples keep viem's object/array value; `components` describes it. */
export type DecodedParam = {
  name: string
  type: string
  value: unknown
  indexed?: boolean
  components?: readonly AbiParameter[]
}

/** Pairs ABI parameters with decoded values (viem returns an array, or an object for named event args). */
export function toParams(inputs: readonly AbiParameter[], values: unknown): DecodedParam[] {
  const list = Array.isArray(values) ? values : undefined
  const record = !list && values && typeof values === 'object' ? (values as Record<string, unknown>) : undefined
  return inputs.map((p, i) => ({
    name: p.name || `arg${i}`,
    type: p.type,
    value: list ? list[i] : record ? record[p.name ?? ''] ?? record[i] : values,
    indexed: 'indexed' in p ? (p.indexed as boolean | undefined) : undefined,
    components: 'components' in p ? (p.components as readonly AbiParameter[]) : undefined,
  }))
}
