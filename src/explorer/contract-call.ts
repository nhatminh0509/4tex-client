import { encodeFunctionData, toFunctionSelector, toFunctionSignature, toHex, type Abi, type AbiFunction, type Address, type Hex } from 'viem'
import { simulateTransaction, type SimClient, type SimulationOutcome } from '../bridge/simulate'
import { decodeOutput } from './decode'
import type { DecodedParam } from './params'

// Calling a contract's functions from its ABI, the way an explorer's Read and Write tabs do: reads and simulations
// are eth_calls on the latest state; writes are sent by the user's wallet elsewhere.

export type ContractFunctions = { read: AbiFunction[]; write: AbiFunction[] }

/** The ABI's functions split into reads (view, pure) and writes, each sorted by name, overloads kept. */
export function contractFunctions(abi: Abi | undefined): ContractFunctions {
  const fns = (abi ?? []).filter((item): item is AbiFunction => item.type === 'function')
  const seen = new Set<string>()
  const unique = fns.filter((fn) => {
    const key = functionSignature(fn)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  const byName = (a: AbiFunction, b: AbiFunction) => a.name.localeCompare(b.name) || a.inputs.length - b.inputs.length
  return {
    read: unique.filter((f) => f.stateMutability === 'view' || f.stateMutability === 'pure').sort(byName),
    write: unique.filter((f) => f.stateMutability === 'nonpayable' || f.stateMutability === 'payable').sort(byName),
  }
}

/** `name(type,type)`: what tells overloads apart. */
export function functionSignature(fn: AbiFunction): string {
  return toFunctionSignature(fn)
}

export const functionSelector = (fn: AbiFunction): Hex => toFunctionSelector(fn)

export type CallOutcome =
  | { status: 'success'; returnData: Hex; outputs?: DecodedParam[]; gas?: bigint }
  | Exclude<SimulationOutcome, { status: 'success' }>

/**
 * Calls `fn` on `address` with `args` as an eth_call: a read, or the simulation of a write from `from` with
 * `value`. The return data is decoded with the function's outputs.
 */
export async function callFunction(
  client: SimClient,
  address: Address,
  fn: AbiFunction,
  args: readonly unknown[],
  opts: { from?: Address; value?: bigint } = {},
): Promise<CallOutcome> {
  const data = encodeFunctionData({ abi: [fn], functionName: fn.name, args } as Parameters<typeof encodeFunctionData>[0])
  const outcome = await simulateTransaction(client, opts.from, {
    to: address,
    data,
    value: opts.value ? toHex(opts.value) : undefined,
  })
  if (outcome.status !== 'success') return outcome
  return { ...outcome, outputs: decodeOutput([fn], data, outcome.returnData) }
}
