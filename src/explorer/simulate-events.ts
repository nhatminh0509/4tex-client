import { isAddress, isHex, toHex, type Abi, type Address, type Hex } from 'viem'
import type { AccountOverride, DappTransaction } from '../bridge/simulate'
import { loadAbiRecord } from '../lib/abi-store'
import { decodeTx, type DecodeDeps, type LogEntry } from './decode'
import { mergeAbis } from './resolve-abi'
import type { ProxyClient } from './proxy'

// The events a simulated call would emit, read with eth_simulateV1, which runs the call like eth_call and also returns
// its logs. Nodes that do not have eth_simulateV1 give no events, and the page says so instead of showing none. The
// logs are then decoded the way the explorer decodes a transaction's logs: by each contract's ABI, then public sources.

export type SimulationEvents =
  | { status: 'ok'; events: LogEntry[] }
  | { status: 'unavailable'; reason: string }

/** One log as eth_simulateV1 returns it; the fields are plain hex strings. */
type RpcLog = { address: Address; topics: Hex[]; data: Hex }

/** One call's result as eth_simulateV1 returns it. A reverted call has no logs. */
type RpcCall = { status?: Hex; logs?: RpcLog[] }

/** The client needs only `request`, which is how eth_simulateV1 is called. Its typed form does not list that method, so it is called untyped below. */
export type SimulateRequestClient = { request: (args: never) => Promise<unknown> }

const shortMessage = (e: unknown) => {
  const err = e as { shortMessage?: unknown; message?: unknown }
  const text = typeof err?.shortMessage === 'string' ? err.shortMessage : typeof err?.message === 'string' ? err.message : String(e)
  return text.split('\n')[0]
}

/** The state overrides in the form eth_simulateV1 and debug_traceCall take: per address, a balance, a nonce and a storage diff. */
export function stateOverridesOf(overrides: AccountOverride[]) {
  return Object.fromEntries(overrides.map((o) => [o.address, {
    ...(o.balance !== undefined ? { balance: toHex(o.balance) } : {}),
    ...(o.nonce !== undefined ? { nonce: toHex(o.nonce) } : {}),
    ...(o.stateDiff?.length ? { stateDiff: Object.fromEntries(o.stateDiff.map((s) => [s.slot, s.value])) } : {}),
  }]))
}

/** A transaction as a JSON-RPC call object: only the fields that are well-formed hex, the sender when there is one. */
export function callObjectOf(from: Address | undefined, tx: DappTransaction): Record<string, Hex> {
  const to = typeof tx.to === 'string' && isAddress(tx.to) ? tx.to : undefined
  const rawData = typeof tx.data === 'string' ? tx.data : tx.input
  const data = typeof rawData === 'string' && isHex(rawData) ? rawData : undefined
  return {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(data ? { data } : {}),
    ...(typeof tx.value === 'string' && isHex(tx.value) ? { value: tx.value } : {}),
    ...(typeof tx.gas === 'string' && isHex(tx.gas) ? { gas: tx.gas } : {}),
  }
}

/** The block tag a call runs on: a block number, or the latest block. */
export const blockTagOf = (blockNumber: bigint | undefined) => (blockNumber === undefined ? 'latest' : toHex(blockNumber))

/** The parameters of eth_simulateV1 for one call on top of a block. `full` asks for the simulated transaction itself, not only its hash. */
export function simulateV1Params(from: Address | undefined, tx: DappTransaction, blockNumber: bigint | undefined, overrides: AccountOverride[] = [], full = false): unknown[] {
  const blockStateCall = {
    ...(overrides.length ? { stateOverrides: stateOverridesOf(overrides) } : {}),
    calls: [callObjectOf(from, tx)],
  }
  return [{ blockStateCalls: [blockStateCall], validation: false, ...(full ? { returnFullTransactions: true } : {}) }, blockTagOf(blockNumber)]
}

/**
 * The logs of a call, not yet decoded. `tx` is the same transaction the eth_call runs, with the same overrides, so the
 * events belong to the result shown next to them.
 */
export async function simulateEvents(
  client: SimulateRequestClient,
  from: Address | undefined,
  tx: DappTransaction,
  blockNumber: bigint | undefined,
  overrides: AccountOverride[] = [],
): Promise<SimulationEvents> {
  let blocks: unknown
  try {
    const request = client.request as unknown as (args: { method: string; params: unknown[] }) => Promise<unknown>
    blocks = await request({ method: 'eth_simulateV1', params: simulateV1Params(from, tx, blockNumber, overrides) })
  } catch (e) {
    return { status: 'unavailable', reason: shortMessage(e) }
  }
  const result = (blocks as { calls?: RpcCall[] }[] | undefined)?.[0]?.calls?.[0]
  if (!result) return { status: 'unavailable', reason: 'The node returned no result for eth_simulateV1.' }

  const events = (result.logs ?? []).map((log, logIndex): LogEntry => ({ logIndex, address: log.address, topics: log.topics, data: log.data }))
  return { status: 'ok', events }
}

/** The decoded logs of a simulated call: `simulateEvents`, then `decodeSimulatedEvents`. Logs that fail to decode stay raw. */
export async function simulatedEvents(
  client: SimulateRequestClient & ProxyClient,
  chainId: number,
  from: Address | undefined,
  tx: DappTransaction,
  blockNumber?: bigint,
  overrides: AccountOverride[] = [],
  pasted: Abi[] = [],
): Promise<SimulationEvents> {
  const raw = await simulateEvents(client, from, tx, blockNumber, overrides)
  if (raw.status !== 'ok') return raw
  return { status: 'ok', events: await decodeSimulatedEvents({ client }, chainId, raw.events, blockNumber, pasted).catch(() => raw.events) }
}

/**
 * Decodes the logs of a simulated call the way the explorer decodes a transaction's logs. The ABIs pasted in the
 * Simulator come first for every contract, then the ABI saved for that address, then the explorer's sources, the
 * built-in ABIs and the saved ABIs matched by selector, and finally public signatures for what is left.
 */
export async function decodeSimulatedEvents(
  deps: DecodeDeps,
  chainId: number,
  events: LogEntry[],
  blockNumber: bigint | undefined,
  pasted: Abi[] = [],
): Promise<LogEntry[]> {
  if (events.length === 0) return events
  const pastedAbi = mergeAbis(...pasted)
  const userAbi = (chain: number, address: Address) => {
    const abi = mergeAbis(pastedAbi, loadAbiRecord(chain, address)?.abi)
    return abi.length ? abi : undefined
  }
  const decoded = await decodeTx({ ...deps, userAbi }, { chainId, to: null, input: '0x', blockNumber, logs: events })
  return decoded.logs
}
