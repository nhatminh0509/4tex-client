// What was typed into a contract function's form, kept in this browser so the form comes back filled when the
// contract is opened again. One entry per chain, contract and function signature, shared by Read, Write and Simulate.

export type FunctionInputs = { texts: string[]; value: string; from: string }

export const INPUTS_LIMIT = 300
const KEY = '4tex:contract-function-inputs'

type Entry = FunctionInputs & { key: string }

export const inputsKey = (chainId: number, address: string, signature: string) => `${chainId}:${address.toLowerCase()}:${signature}`

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((s) => typeof s === 'string')
const isEntry = (v: unknown): v is Entry => {
  const e = v as Entry
  return typeof e === 'object' && e !== null && typeof e.key === 'string' && isStrings(e.texts) && typeof e.value === 'string' && typeof e.from === 'string'
}

function load(): Entry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isEntry) : []
  } catch {
    return []
  }
}

/** The saved input of a function, or none when nothing was typed, the storage is blocked, or `arity` no longer matches. */
export function loadFunctionInputs(key: string, arity: number): FunctionInputs | undefined {
  const entry = load().find((e) => e.key === key)
  return entry && entry.texts.length === arity ? { texts: entry.texts, value: entry.value, from: entry.from } : undefined
}

/** The list with `entry` first and an older one for its key dropped; an empty form removes the key. At most INPUTS_LIMIT long. */
export function withInputs(list: readonly Entry[], key: string, inputs: FunctionInputs): Entry[] {
  const rest = list.filter((e) => e.key !== key)
  const empty = inputs.texts.every((t) => !t.trim()) && !inputs.value.trim() && !inputs.from.trim()
  return (empty ? rest : [{ key, ...inputs }, ...rest]).slice(0, INPUTS_LIMIT)
}

export function saveFunctionInputs(key: string, inputs: FunctionInputs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(withInputs(load(), key, inputs)))
  } catch {
    // Blocked or full storage: the form still works, it is just not remembered.
  }
}
