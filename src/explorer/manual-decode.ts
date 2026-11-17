import { parseAbi, sliceHex, size, zeroAddress, type Abi, type Hex } from 'viem'
import { parseAbiText } from '../lib/abi-store'
import type { AbiSource } from './abi-sources'
import { libraryAbi, libraryAbiName } from './abi-library'
import { decodeCall, decodeError, decodeKnown, decodeLog, guessFromSignatures, type Decoded } from './decode'
import type { ResolvedAbi } from './resolve-abi'
import { lookupSignatures, type SignatureMap } from './signatures'

/**
 * What the decoder page was given: a function call's calldata, an event's topics and data, or the revert data of
 * a failed call (an error's 4-byte selector followed by its arguments).
 */
export type ManualInput =
  | { kind: 'calldata'; data: Hex }
  | { kind: 'event'; topics: Hex[]; data: Hex }
  | { kind: 'error'; data: Hex }

export type ManualInputFields = { mode: 'calldata' | 'event' | 'error'; data: string; topics: string; eventData: string }

/** What a decoding is looked up by: a selector for a call or an error, topic0 for an event. */
export const selectorKeyOf = (input: ManualInput): Hex => (input.kind === 'event' ? input.topics[0] : sliceHex(input.data, 0, 4))

/** Hex text with or without `0x`, as lowercase `0x` hex with whole bytes; undefined when it is not hex. */
export function normalizeHex(text: string): Hex | undefined {
  const t = text.trim()
  const h = /^0x/i.test(t) ? `0x${t.slice(2)}` : `0x${t}`
  return /^0x[0-9a-f]*$/i.test(h) && h.length % 2 === 0 ? (h.toLowerCase() as Hex) : undefined
}

/**
 * Checks what was typed into the page. Empty fields are an error, except an event's data, which may be
 * empty (an event with only indexed parameters has none).
 */
export function parseManualInput(fields: ManualInputFields): { input?: ManualInput; error?: string } {
  if (fields.mode === 'calldata' || fields.mode === 'error') {
    const data = normalizeHex(fields.data)
    if (!fields.data.trim()) return { error: fields.mode === 'calldata' ? 'Paste the transaction input (calldata).' : 'Paste the revert data.' }
    if (!data) return { error: 'The input is not hex data.' }
    if (size(data) < 4) return { error: 'The input is shorter than a 4-byte selector.' }
    return { input: fields.mode === 'calldata' ? { kind: 'calldata', data } : { kind: 'error', data } }
  }
  const topics = fields.topics.split(/[\s,]+/).filter(Boolean)
  if (topics.length === 0) return { error: 'Paste the event topics, topic0 (the event signature hash) first.' }
  const parsedTopics: Hex[] = []
  for (const [i, t] of topics.entries()) {
    const topic = normalizeHex(t)
    if (!topic || topic.length !== 66) return { error: `Topic ${i} is not a 32-byte hex value.` }
    parsedTopics.push(topic)
  }
  const data = fields.eventData.trim() ? normalizeHex(fields.eventData) : '0x'
  if (!data) return { error: 'The event data is not hex data.' }
  return { input: { kind: 'event', topics: parsedTopics, data } }
}

/**
 * Reads an ABI typed by the user: a JSON ABI (an array, or an object with an `abi` field), or human-readable
 * lines such as `transfer(address,uint256)` or `event Transfer(address indexed from, address indexed to, uint256 value)`.
 * A line without `function`, `event` or `error` is taken as a function.
 */
export function parseAbiInput(text: string): { abi?: Abi; error?: string } {
  const trimmed = text.trim()
  if (!trimmed) return {}
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) return parseAbiText(trimmed)
  const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean)
  try {
    return { abi: parseAbi(lines.map((l) => (/^(function|event|error)\s/.test(l) ? l : `function ${l}`))) as Abi }
  } catch (e) {
    return { error: `Not a JSON ABI or readable signatures: ${(e as Error).message.split('\n')[0]}` }
  }
}

export type ManualDeps = {
  /** An ABI the user pasted or picked; it decodes before the saved ones, the common ones and the signature lookup. */
  abi?: Abi
  /** Its name in the ABI library, when it comes from there. */
  abiName?: string
  chainId: number
  signal?: AbortSignal
  lookup?: typeof lookupSignatures
  library?: (chainId: number) => Abi
  libraryName?: (chainId: number, selector: Hex) => string | undefined
}

/**
 * Decodes a call, an event or a revert the way a transaction is decoded (the chosen ABI, then the common ABIs,
 * then the saved ABIs by selector), and as a last resort names it from the public signature databases.
 */
export async function decodeManual(input: ManualInput, deps: ManualDeps): Promise<Decoded | undefined> {
  const chosen: ResolvedAbi | undefined = deps.abi ? { abi: deps.abi, source: 'user', abiName: deps.abiName } : undefined
  const decode = (abi: Abi, source: AbiSource): Decoded | undefined => {
    if (input.kind === 'calldata') return decodeCall(abi, input.data, source)
    if (input.kind === 'error') return decodeError(abi, input.data, source)
    return decodeLog(abi, { address: zeroAddress, topics: input.topics, data: input.data }, source)
  }
  const library = (deps.library ?? libraryAbi)(deps.chainId)
  const libraryName = (selector: Hex) => (deps.libraryName ?? libraryAbiName)(deps.chainId, selector)
  const known = decodeKnown(chosen, decode, library, libraryName)
  if (known) return known

  const key = selectorKeyOf(input)
  const sigs: SignatureMap = await (deps.lookup ?? lookupSignatures)(
    input.kind === 'event' ? { topics: [key] } : { selectors: [key] },
    { signal: deps.signal },
  ).catch(() => new Map() as SignatureMap)
  if (input.kind === 'event') return guessFromSignatures(sigs, key, 'event', input.topics.length, decode)
  return guessFromSignatures(sigs, key, input.kind === 'error' ? 'error' : 'function', 0, decode)
}
