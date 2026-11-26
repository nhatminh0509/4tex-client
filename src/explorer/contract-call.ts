import { decodeFunctionData, encodeFunctionData, sliceHex, toFunctionSelector, toFunctionSignature, toHex, type Abi, type AbiFunction, type Address, type Hex } from 'viem'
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

/**
 * The function that calldata calls, out of a contract's functions, with its arguments decoded from the calldata.
 * Overloads may share a selector, so the first candidate whose re-encoding gives back the calldata exactly wins.
 */
export function matchCalldata(fns: readonly AbiFunction[], data: Hex): { fn: AbiFunction; args: unknown[] } | { error: string } {
  const selector = sliceHex(data, 0, 4).toLowerCase()
  const candidates = fns.filter((fn) => functionSelector(fn).toLowerCase() === selector)
  if (candidates.length === 0) return { error: `No function of this contract has the selector ${selector}.` }
  let loose: { fn: AbiFunction; args: unknown[] } | undefined
  for (const fn of candidates) {
    try {
      const args = [...(decodeFunctionData({ abi: [fn], data }).args ?? [])]
      const exact = encodeFunctionData({ abi: [fn], functionName: fn.name, args } as Parameters<typeof encodeFunctionData>[0]).toLowerCase() === data.toLowerCase()
      if (exact) return { fn, args }
      loose ??= { fn, args }
    } catch {
      // Try the next candidate.
    }
  }
  return loose ?? { error: `The arguments do not fit ${functionSignature(candidates[0])}.` }
}

export type CallOutcome =
  | { status: 'success'; returnData: Hex; outputs?: DecodedParam[]; gas?: bigint }
  | Exclude<SimulationOutcome, { status: 'success' }>

/**
 * Calls `fn` on `address` with `args` as an eth_call: a read, or the simulation of a write from `from` with
 * `value`, on the latest block or `blockNumber`. The return data is decoded with the function's outputs.
 */
export async function callFunction(
  client: SimClient,
  address: Address,
  fn: AbiFunction,
  args: readonly unknown[],
  opts: { from?: Address; value?: bigint; blockNumber?: bigint } = {},
): Promise<CallOutcome> {
  const data = encodeFunctionData({ abi: [fn], functionName: fn.name, args } as Parameters<typeof encodeFunctionData>[0])
  const outcome = await simulateTransaction(client, opts.from, {
    to: address,
    data,
    value: opts.value ? toHex(opts.value) : undefined,
  }, opts.blockNumber)
  if (outcome.status !== 'success') return outcome
  return { ...outcome, outputs: decodeOutput([fn], data, outcome.returnData) }
}
