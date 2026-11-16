import {
  decodeErrorResult, decodeEventLog, decodeFunctionData, decodeFunctionResult, encodeFunctionData, getAddress, parseAbiItem, size, sliceHex,
  toEventSelector, toFunctionSelector, type Abi, type AbiEvent, type AbiFunction, type AbiParameter, type Address, type Hex,
} from 'viem'
import { decodeRouterCalldata, type RouterCommand } from '../router/decode-commands'
import type { AbiSource } from './abi-sources'
import { libraryAbi, libraryAbiName } from './abi-library'
import { COMMON_ABI } from './builtin-abis'
import { toParams, type DecodedParam } from './params'
import { resolveAbi, type ResolveDeps, type ResolvedAbi } from './resolve-abi'
import { lookupSignatures, type SignatureMap } from './signatures'

/** Selector of an ABI item, or undefined when the item is malformed (saved ABIs are not trusted). */
const selectorOf = (item: AbiFunction | AbiEvent): Hex | undefined => {
  try {
    return item.type === 'event' ? toEventSelector(item) : toFunctionSelector(item)
  } catch {
    return undefined
  }
}

type SelectorIndex = { functions: Map<Hex, AbiFunction[]>; events: Map<Hex, AbiEvent[]> }
const indexes = new WeakMap<Abi, SelectorIndex>()

/** Functions and events of an ABI grouped by 4-byte selector / topic0, built once per ABI array. */
export function selectorIndex(abi: Abi): SelectorIndex {
  let index = indexes.get(abi)
  if (!index) {
    index = { functions: new Map(), events: new Map() }
    for (const item of abi) {
      if (item.type !== 'function' && !(item.type === 'event' && !item.anonymous)) continue
      const sel = selectorOf(item)
      if (!sel) continue
      const map = (item.type === 'function' ? index.functions : index.events) as Map<Hex, (AbiFunction | AbiEvent)[]>
      map.set(sel, [...(map.get(sel) ?? []), item])
    }
    indexes.set(abi, index)
  }
  return index
}

/** A decoded function call, event or error. `source` says which ABI decoded it. */
export type Decoded = {
  name: string
  signature: string
  params: DecodedParam[]
  source: AbiSource
  /** 4-byte selector of a call or error, topic0 of an event (lowercase). */
  selector: Hex
  /** For an ABI of yours (`user` or `library`): its name in the ABI library. */
  abiName?: string
}

export type LogEntry = {
  logIndex: number
  address: Address
  topics: readonly Hex[]
  data: Hex
  decoded?: Decoded
}

export type RawLog = { address: Address; topics: readonly Hex[]; data: Hex; logIndex?: number | null }

export const signatureOf = (name: string, inputs: readonly AbiParameter[]) =>
  `${name}(${inputs.map(formatType).join(',')})`

const formatType = (p: AbiParameter): string =>
  p.type.startsWith('tuple')
    ? `(${('components' in p ? p.components : []).map(formatType).join(',')})${p.type.slice(5)}`
    : p.type

/**
 * Decodes calldata with an ABI by its 4-byte selector; undefined when no function matches or the data does
 * not fit. Several entries can share a selector (guessed signatures collide): the first whose re-encoding
 * gives back exactly the calldata wins. With `exact` nothing else is accepted, which keeps accidental
 * selector matches on arbitrary bytes from being shown as calls.
 */
export function decodeCall(abi: Abi, data: Hex, source: AbiSource, opts: { exact?: boolean } = {}): Decoded | undefined {
  if (size(data) < 4) return undefined
  let loose: Decoded | undefined
  for (const fn of selectorIndex(abi).functions.get(sliceHex(data, 0, 4)) ?? []) {
    try {
      const { args } = decodeFunctionData({ abi: [fn], data })
      const decoded = { name: fn.name, signature: signatureOf(fn.name, fn.inputs), params: toParams(fn.inputs, args ?? []), source, selector: sliceHex(data, 0, 4).toLowerCase() as Hex }
      const exact = encodeFunctionData({ abi: [fn], functionName: fn.name, args: args ?? [] } as unknown as Parameters<typeof encodeFunctionData>[0]).toLowerCase() === data.toLowerCase()
      if (exact) return decoded
      loose ??= decoded
    } catch {
      // Try the next candidate.
    }
  }
  return opts.exact ? undefined : loose
}

/** Decodes a function's return data with the ABI that decoded its call. */
export function decodeOutput(abi: Abi, input: Hex, output: Hex): DecodedParam[] | undefined {
  if (size(input) < 4 || output === '0x') return undefined
  const fn = selectorIndex(abi).functions.get(sliceHex(input, 0, 4))?.[0]
  if (!fn || fn.outputs.length === 0) return undefined
  try {
    const result = decodeFunctionResult({ abi: [fn], functionName: fn.name, data: output } as Parameters<typeof decodeFunctionResult>[0])
    return toParams(fn.outputs, fn.outputs.length === 1 ? [result] : result)
  } catch {
    return undefined
  }
}

/** Decodes an event log with an ABI; undefined when no event matches topic0 or the data does not fit. */
export function decodeLog(abi: Abi, log: RawLog, source: AbiSource): Decoded | undefined {
  const topic0 = log.topics[0]
  if (!topic0) return undefined
  for (const ev of selectorIndex(abi).events.get(topic0) ?? []) {
    try {
      const { args } = decodeEventLog({ abi: [ev], topics: log.topics as [Hex, ...Hex[]], data: log.data, strict: true })
      return { name: ev.name, signature: signatureOf(ev.name, ev.inputs), params: toParams(ev.inputs, args), source, selector: topic0.toLowerCase() as Hex }
    } catch {
      // Same topic0, different indexed layout: try the next one.
    }
  }
  return undefined
}

/** Decodes revert data with an ABI's custom errors (`Error(string)` and `Panic(uint256)` are built in). */
export function decodeError(abi: Abi, data: Hex, source: AbiSource): Decoded | undefined {
  try {
    const { errorName, args, abiItem } = decodeErrorResult({ abi, data })
    const inputs = (abiItem as { inputs?: readonly AbiParameter[] }).inputs ?? []
    return { name: errorName, signature: signatureOf(errorName, inputs), params: toParams(inputs, args ?? []), source, selector: sliceHex(data, 0, 4).toLowerCase() as Hex }
  } catch {
    return undefined
  }
}

const parseFunctionSig = (sig: string): AbiFunction | undefined => {
  try {
    const item = parseAbiItem(`function ${sig}`) as AbiFunction
    return item.type === 'function' ? item : undefined
  } catch {
    return undefined
  }
}

function* choose(n: number, k: number, start = 0, picked: number[] = []): Generator<number[]> {
  if (picked.length === k) { yield picked; return }
  for (let i = start; i < n; i++) yield* choose(n, k, i + 1, [...picked, i])
}

/** Builds candidate ABIs from text signatures. Events get every placement of `indexed` that fits the topic count. */
export function abiFromSignatures(sigs: readonly string[], kind: 'function' | 'event' | 'error', topicCount = 0): Abi {
  const out: Abi[number][] = []
  for (const sig of sigs) {
    const fn = parseFunctionSig(sig)
    if (!fn) continue
    if (kind === 'function') out.push(fn)
    else if (kind === 'error') out.push({ type: 'error', name: fn.name, inputs: fn.inputs })
    else {
      const indexedCount = topicCount - 1
      if (indexedCount < 0 || indexedCount > Math.min(3, fn.inputs.length)) continue
      for (const pick of choose(fn.inputs.length, indexedCount)) {
        out.push({ type: 'event', name: fn.name, inputs: fn.inputs.map((p, i) => ({ ...p, indexed: pick.includes(i) })) } as AbiEvent)
      }
    }
  }
  return out
}

export type DecodedTx = {
  call?: Decoded
  /** Universal Router `execute`: its commands, with V4_SWAP actions. */
  routerCommands?: RouterCommand[]
  logs: LogEntry[]
  /** ABI resolution per contract address that appears in the call or logs. */
  contracts: Record<Address, ResolvedAbi>
}

export type DecodeTxInput = {
  chainId: number
  to: Address | null
  input: Hex
  blockNumber?: bigint
  logs: readonly RawLog[]
}

export type DecodeDeps = ResolveDeps & {
  signal?: AbortSignal
  lookup?: typeof lookupSignatures
  /** The ABIs saved by the user for a chain, searched by selector; defaults to the browser's saved ABIs. */
  library?: (chainId: number) => Abi
  /** The name of the library ABI a selector was found in; defaults to the browser's saved ABIs. */
  libraryName?: (chainId: number, selector: Hex) => string | undefined
}

/** Resolves ABIs for every contract the tx touched, in parallel. */
export async function resolveContracts(deps: DecodeDeps, chainId: number, addresses: Address[], blockNumber?: bigint) {
  const unique = [...new Set(addresses.map((a) => getAddress(a)))]
  const entries = await Promise.all(unique.map(async (a) => [a, await resolveAbi(deps, chainId, a, { blockNumber, signal: deps.signal })] as const))
  return Object.fromEntries(entries) as Record<Address, ResolvedAbi>
}

/**
 * Decodes with a contract's own ABI first, then the common ERC20/Uniswap ABI, then every ABI the user has
 * saved (matched by selector, whatever address it was saved for).
 */
export function decodeKnown(
  resolved: ResolvedAbi | undefined,
  decode: (abi: Abi, source: AbiSource) => Decoded | undefined,
  library?: Abi,
  libraryName?: (selector: Hex) => string | undefined,
): Decoded | undefined {
  const own = resolved?.abi && resolved.source ? decode(resolved.abi, resolved.source) : undefined
  // An ABI of yours is shown by its name in the library.
  if (own) return resolved?.source === 'user' && resolved.abiName ? { ...own, abiName: resolved.abiName } : own
  const common = decode(COMMON_ABI, 'built-in')
  if (common) return common
  const matched = library?.length ? decode(library, 'library') : undefined
  return matched ? { ...matched, abiName: libraryName?.(matched.selector) } : undefined
}

/** Selectors and topics still undecoded, for one signature lookup. */
export function guessFromSignatures<T>(
  sigs: SignatureMap, key: Hex, kind: 'function' | 'event' | 'error', topicCount: number,
  decode: (abi: Abi, source: AbiSource) => T | undefined,
): T | undefined {
  const candidates = sigs.get(key.toLowerCase() as Hex)
  if (!candidates?.length) return undefined
  const abi = abiFromSignatures(candidates, kind, topicCount)
  return decode(abi, 'guessed')
}

/** Decodes a mined transaction's input and logs, resolving each contract's ABI and guessing what is left. */
export async function decodeTx(deps: DecodeDeps, tx: DecodeTxInput): Promise<DecodedTx> {
  const addresses = [...(tx.to ? [tx.to] : []), ...tx.logs.map((l) => l.address)]
  const contracts = await resolveContracts(deps, tx.chainId, addresses, tx.blockNumber)
  const library = (deps.library ?? libraryAbi)(tx.chainId)
  const libraryName = (selector: Hex) => (deps.libraryName ?? libraryAbiName)(tx.chainId, selector)

  const to = tx.to ? getAddress(tx.to) : undefined
  let call = to ? decodeKnown(contracts[to], (abi, src) => decodeCall(abi, tx.input, src), library, libraryName) : undefined
  const logs: LogEntry[] = tx.logs.map((l, i) => {
    const address = getAddress(l.address)
    return {
      logIndex: l.logIndex ?? i, address, topics: l.topics, data: l.data,
      decoded: decodeKnown(contracts[address], (abi, src) => decodeLog(abi, l, src), library, libraryName),
    }
  })

  const selectors = to && !call && size(tx.input) >= 4 ? [sliceHex(tx.input, 0, 4)] : []
  const topics = logs.filter((l) => !l.decoded && l.topics[0]).map((l) => l.topics[0])
  if (selectors.length || topics.length) {
    const sigs = await (deps.lookup ?? lookupSignatures)({ selectors, topics }, { signal: deps.signal }).catch(() => new Map() as SignatureMap)
    if (selectors.length) call = guessFromSignatures(sigs, selectors[0], 'function', 0, (abi, src) => decodeCall(abi, tx.input, src))
    for (const l of logs) {
      if (!l.decoded && l.topics[0]) l.decoded = guessFromSignatures(sigs, l.topics[0], 'event', l.topics.length, (abi, src) => decodeLog(abi, l, src))
    }
  }

  const routerCommands = call?.name === 'execute' ? decodeRouterCalldata(tx.input) : undefined
  return { call, routerCommands, logs, contracts }
}
