import type { AbiFunction, AbiParameter, Address } from 'viem'
import { functionSignature } from './contract-call'

// The Foundry `cast` command that makes the same call as a function's form: `cast call` for a read or a simulation,
// `cast send` for a write. Arguments are written in cast's own syntax: arrays as [a,b], tuples as (a,b).

const SHELL_SAFE = /^[A-Za-z0-9_.,:/+=-]+$/
const ARRAY = /^(.*)\[(\d*)\]$/

/** One word for a POSIX shell: left as it is when nothing in it is special, else single-quoted. */
export function shellQuote(text: string): string {
  return SHELL_SAFE.test(text) ? text : `'${text.replace(/'/g, `'\\''`)}'`
}

/** A parsed argument value written the way cast reads it. */
export function castValue(param: AbiParameter, value: unknown): string {
  const array = ARRAY.exec(param.type)
  if (array) {
    const items = value as unknown[]
    return `[${items.map((item) => castValue({ ...param, type: array[1] }, item)).join(',')}]`
  }
  if (param.type === 'tuple') {
    const components = 'components' in param ? (param.components as readonly AbiParameter[]) : []
    return `(${components.map((c, i) => castValue(c, Array.isArray(value) ? value[i] : (value as Record<string, unknown>)[c.name || String(i)])).join(',')})`
  }
  return String(value)
}

export type CastCommandInput = {
  /** A write is sent with `cast send`; anything else is an eth_call with `cast call`. */
  write: boolean
  address: Address
  fn: AbiFunction
  /** The argument values, as parseArgs returns them. */
  args: readonly unknown[]
  /** The sender of a simulation, when one is given. */
  from?: Address
  /** The native value in wei, when it is not zero. */
  value?: bigint
  /** The RPC URL to query; cast falls back to its own default when it is left out. */
  rpcUrl?: string
}

/**
 * The cast command for a call to `fn` on `address`. A write asks for the signer interactively, so no key is put in
 * the command. Every argument is shell-quoted, so the command can be pasted into a terminal as it is.
 */
export function castCommand({ write, address, fn, args, from, value, rpcUrl }: CastCommandInput): string {
  const parts = [write ? 'cast send' : 'cast call', address, `"${functionSignature(fn)}"`]
  parts.push(...fn.inputs.map((input, i) => shellQuote(castValue(input, args[i]))))
  if (from && !write) parts.push('--from', from)
  if (value && value > 0n) parts.push('--value', value.toString())
  if (rpcUrl) parts.push('--rpc-url', shellQuote(rpcUrl))
  if (write) parts.push('--interactive')
  return parts.join(' ')
}
