import { BaseError, HttpRequestError, getAddress, isHex, size, sliceHex, type Address, type Hex } from 'viem'
import { decodeRevert, type RevertFrame } from '../v4/errors'
import type { DecodedParam } from './params'
import {
  decodeCall, decodeKnown, decodeOutput, guessFromSignatures, resolveContracts, type DecodeDeps, type Decoded,
} from './decode'
import { libraryAbi, libraryAbiName } from './abi-library'
import type { ResolvedAbi } from './resolve-abi'
import { lookupSignatures, type SignatureMap } from './signatures'

/** One frame of geth's `callTracer` output. */
export type CallFrame = {
  type: string
  from: Address
  to?: Address
  value?: Hex
  gas?: Hex
  gasUsed?: Hex
  input: Hex
  output?: Hex
  error?: string
  revertReason?: string
  calls?: CallFrame[]
}

export type TraceResult =
  | { status: 'ok'; root: CallFrame; source?: string }
  | { status: 'unsupported'; reason: string }
  | { status: 'error'; message: string }

/** The subset of a viem client this module needs. */
// `request` is typed loosely: viem's public RPC schema does not list debug_* methods.
export type TraceClient = { request: (args: { method: string; params: unknown[] }) => Promise<unknown> }

// RPCs that refused the trace method once are not asked again this session.
const unsupported = new Map<string, string>()

export const traceUnsupportedReason = (rpcKey: string) => unsupported.get(rpcKey)

// JSON-RPC "method not found" and "method not supported".
const UNSUPPORTED_CODES = new Set([-32601, -32004])
const UNSUPPORTED_TEXT = /method.*(not found|not supported|not available|does not exist|is not whitelisted|not allowed)|unsupported method|not enabled|debug_traceTransaction.*(unavailable|disabled)|tracing.*not (supported|available)|rejected due to request filter|not whitelisted/i
// HTTP statuses public RPCs answer with when they block a method (Base's public RPC: 401 "rejected due to
// request filter settings").
const UNSUPPORTED_STATUS = [401, 403, 404, 405]

/** True when an RPC error means the node does not offer `debug_traceTransaction`, as opposed to a failed trace. */
export function isUnsupportedTraceError(err: unknown): boolean {
  if (err instanceof HttpRequestError && err.status !== undefined && UNSUPPORTED_STATUS.includes(err.status)) return true
  let hit = false
  if (err instanceof BaseError) {
    err.walk((e) => {
      const code = (e as { code?: unknown }).code
      if (typeof code === 'number' && UNSUPPORTED_CODES.has(code)) hit = true
      const status = (e as { status?: unknown }).status
      if (typeof status === 'number' && UNSUPPORTED_STATUS.includes(status)) hit = true
      if (UNSUPPORTED_TEXT.test((e as Error).message ?? '')) hit = true
      return hit
    })
  }
  return hit || UNSUPPORTED_TEXT.test(String((err as Error)?.message ?? err))
}

// The RPC's own message (`details`) says more than viem's generic "RPC Request failed.".
const shortMessage = (err: unknown) =>
  (err instanceof BaseError ? err.details || err.shortMessage : String((err as Error)?.message ?? err)).split('\n')[0]

/** Asks the RPC for a call trace with `method` and `params`. `rpcKey` (chain id and RPC URL) remembers RPCs that do not support it. */
async function askTrace(client: TraceClient, method: string, params: unknown[], rpcKey: string, what: string): Promise<TraceResult> {
  const known = unsupported.get(rpcKey)
  if (known) return { status: 'unsupported', reason: known }
  try {
    const root = await client.request({ method, params }) as CallFrame | null
    if (!root || typeof root !== 'object' || !isHex(root.input)) return { status: 'error', message: `The RPC returned no call trace${what}` }
    return { status: 'ok', root }
  } catch (err) {
    if (isUnsupportedTraceError(err)) {
      const reason = shortMessage(err)
      unsupported.set(rpcKey, reason)
      return { status: 'unsupported', reason }
    }
    return { status: 'error', message: shortMessage(err) }
  }
}

/** Asks the RPC for a call trace. `rpcKey` (chain id and RPC URL) remembers RPCs that do not support it. */
export const fetchCallTrace = (client: TraceClient, hash: Hex, rpcKey: string): Promise<TraceResult> =>
  askTrace(client, 'debug_traceTransaction', [hash, { tracer: 'callTracer' }], rpcKey, '')

/** A call to trace without sending it: the call object, the block it runs on top of, and the state set before it runs. */
export type TraceCall = { call: Record<string, Hex>; block: Hex | 'latest'; stateOverrides?: Record<string, unknown> }

/** The key under which an RPC's support of debug_traceCall is remembered, apart from debug_traceTransaction. */
export const traceCallKey = (rpcKey: string) => `${rpcKey}|debug_traceCall`

/** Asks the RPC for the call trace of a call that is not sent (debug_traceCall, same callTracer output). */
export const fetchTraceCall = (client: TraceClient, request: TraceCall, rpcKey: string): Promise<TraceResult> =>
  askTrace(client, 'debug_traceCall', [
    request.call, request.block, { tracer: 'callTracer', ...(request.stateOverrides ? { stateOverrides: request.stateOverrides } : {}) },
  ], traceCallKey(rpcKey), ' for this call')

export function clearTraceSupportCache() {
  unsupported.clear()
}

/**
 * Public RPCs that answer `debug_traceTransaction`, per chain. Like the explorers, they are asked with the page,
 * before the user's own RPCs (which are asked only when the user loads a trace). Checked on 2026-11-18: Base's
 * dRPC endpoint has open CORS and supports callTracer.
 */
export const DEFAULT_TRACE_RPCS: Readonly<Record<number, readonly string[]>> = {
  8453: ['https://base.drpc.org'],
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** The first trace one of the chain's default trace RPCs gives, with the host it came from. */
async function fromDefaultRpcs(chainId: number, ask: (url: string) => Promise<TraceResult>): Promise<{ root: CallFrame; source: string } | undefined> {
  for (const url of DEFAULT_TRACE_RPCS[chainId] ?? []) {
    const r = await ask(url)
    if (r.status === 'ok') return { root: r.root, source: hostOf(url) }
  }
  return undefined
}

/**
 * The call trace from the chain's default trace RPCs, tried in order; undefined when none has one (or the chain
 * has none). `clientFor` builds a client for one URL, so this stays testable.
 */
export const fetchDefaultTrace = (chainId: number, hash: Hex, clientFor: (url: string) => TraceClient) =>
  fromDefaultRpcs(chainId, (url) => fetchCallTrace(clientFor(url), hash, `${chainId}|default-trace|${url}`))

/** The trace of a call that is not sent, from the chain's default trace RPCs; undefined when none gives one. */
export const fetchDefaultTraceCall = (chainId: number, request: TraceCall, clientFor: (url: string) => TraceClient) =>
  fromDefaultRpcs(chainId, (url) => fetchTraceCall(clientFor(url), request, `${chainId}|default-trace|${url}`))

export type DecodedFrame = {
  id: string
  depth: number
  type: string
  from: Address
  to?: Address
  value: bigint
  gasUsed?: bigint
  input: Hex
  output?: Hex
  call?: Decoded
  outputParams?: DecodedParam[]
  /** Set when the frame reverted. */
  error?: string
  revert?: RevertFrame[]
  revertReason?: string
  calls: DecodedFrame[]
}

const big = (v: Hex | undefined) => (v && isHex(v) && v !== '0x' ? BigInt(v) : 0n)

/** Frames whose input is init code or empty, never calldata. */
const isCallLike = (f: CallFrame) => !/^(CREATE|CREATE2|SELFDESTRUCT)$/i.test(f.type)

/** Tracers omit `input` on some frames (e.g. SELFDESTRUCT); treat it as empty instead of failing. */
const inputOf = (f: CallFrame): Hex => (isHex(f.input) ? f.input : '0x')

/** A frame whose calldata can be decoded as a function call. */
const decodable = (f: CallFrame) => Boolean(f.to) && isCallLike(f) && size(inputOf(f)) >= 4

function collect(frame: CallFrame, out: CallFrame[] = []): CallFrame[] {
  out.push(frame)
  for (const c of frame.calls ?? []) collect(c, out)
  return out
}

/**
 * Decodes every frame of a call trace with the resolved ABIs, the common ABI, and signature guesses.
 * DELEGATECALL frames decode with the ABI of their `to`, the implementation that runs.
 */
export async function decodeTrace(deps: DecodeDeps, chainId: number, root: CallFrame, blockNumber?: bigint): Promise<{ root: DecodedFrame; contracts: Record<Address, ResolvedAbi> }> {
  const frames = collect(root)
  const contracts = await resolveContracts(deps, chainId, frames.flatMap((f) => (f.to ? [f.to] : [])), blockNumber)
  const allAbis = Object.values(contracts).flatMap((c) => (c.abi ? [c.abi] : []))
  const abiOf = (to?: Address) => (to ? contracts[getAddress(to)] : undefined)

  const known = new Map<CallFrame, Decoded | undefined>()
  const library = (deps.library ?? libraryAbi)(chainId)
  const libraryName = (selector: Hex) => (deps.libraryName ?? libraryAbiName)(chainId, selector)
  for (const f of frames) known.set(f, decodable(f) ? decodeKnown(abiOf(f.to), (abi, src) => decodeCall(abi, inputOf(f), src), library, libraryName) : undefined)

  const missing = [...new Set(frames.filter((f) => decodable(f) && !known.get(f)).map((f) => sliceHex(inputOf(f), 0, 4).toLowerCase() as Hex))]
  let sigs: SignatureMap = new Map()
  if (missing.length) sigs = await (deps.lookup ?? lookupSignatures)({ selectors: missing }, { signal: deps.signal }).catch(() => new Map())

  let counter = 0
  const build = (f: CallFrame, depth: number): DecodedFrame => {
    const resolved = abiOf(f.to)
    const call = known.get(f)
      ?? (decodable(f) ? guessFromSignatures(sigs, sliceHex(inputOf(f), 0, 4), 'function', 0, (abi, src) => decodeCall(abi, inputOf(f), src)) : undefined)
    const reverted = Boolean(f.error)
    const out = f.output && f.output !== '0x' ? f.output : undefined
    return {
      id: `${counter++}`,
      depth,
      type: f.type,
      from: getAddress(f.from),
      to: f.to ? getAddress(f.to) : undefined,
      value: big(f.value),
      gasUsed: f.gasUsed ? big(f.gasUsed) : undefined,
      input: inputOf(f),
      output: out,
      call,
      outputParams: !reverted && out && resolved?.abi && decodable(f) ? decodeOutput(resolved.abi, inputOf(f), out) : undefined,
      error: f.error,
      revert: reverted && out ? decodeRevert(out, allAbis) : undefined,
      revertReason: f.revertReason,
      calls: (f.calls ?? []).map((c) => build(c, depth + 1)),
    }
  }
  return { root: build(root, 0), contracts }
}
