import { isAddress, isHex, type Abi, type Address, type Hex, type PublicClient } from 'viem'
import { decodeRevertWithGuess } from '../explorer/revert'
import { formatFrame, revertDataOf } from '../v4/errors'

// Runs a dapp's transaction as an eth_call from any address, on the latest state, without sending it. This is
// how the bridge "sends" for an impersonated address: it has no key, so it shows what would happen instead.

export type SimulationOutcome =
  | { status: 'success'; returnData: Hex; gas?: bigint }
  | { status: 'reverted'; reason: string; data?: Hex }
  | { status: 'failed'; reason: string }

export type SimClient = Pick<PublicClient, 'call' | 'estimateGas'>

/** The transaction fields a dapp sends, as hex strings; anything malformed is left out rather than guessed. */
export type DappTransaction = { from?: unknown; to?: unknown; data?: unknown; input?: unknown; value?: unknown; gas?: unknown }

const hexBigInt = (v: unknown): bigint | undefined => {
  if (typeof v !== 'string' || !isHex(v)) return undefined
  try {
    return BigInt(v)
  } catch {
    return undefined
  }
}

const shortMessage = (e: unknown) => {
  const err = e as { shortMessage?: unknown; message?: unknown }
  const text = typeof err?.shortMessage === 'string' ? err.shortMessage : typeof err?.message === 'string' ? err.message : String(e)
  return text.split('\n')[0]
}

/** Runs `tx` as an eth_call on the latest state, from `from` when given (a plain read needs no sender). */
/** `blockNumber` runs the call on the state of that block instead of the latest one. `abis` names custom errors to decode a revert with. */
export async function simulateTransaction(client: SimClient, from: Address | undefined, tx: DappTransaction, blockNumber?: bigint, abis: Abi[] = []): Promise<SimulationOutcome> {
  const to = typeof tx.to === 'string' && isAddress(tx.to) ? tx.to : undefined
  const rawData = typeof tx.data === 'string' ? tx.data : tx.input
  const data = typeof rawData === 'string' && isHex(rawData) ? rawData : undefined
  const value = hexBigInt(tx.value)
  const gas = hexBigInt(tx.gas)
  const request = { account: from, to, data, value, blockNumber }
  try {
    const { data: returnData } = await client.call({ ...request, gas })
    // Gas is extra information: a node that cannot estimate it does not make the call fail.
    const estimated = await client.estimateGas(request).catch(() => undefined)
    return { status: 'success', returnData: returnData ?? '0x', gas: estimated }
  } catch (e) {
    const revert = revertDataOf(e)
    if (revert === undefined) return { status: 'failed', reason: shortMessage(e) }
    const frames = await decodeRevertWithGuess(revert, abis).catch(() => [])
    return { status: 'reverted', reason: frames.length ? frames.map(formatFrame).join(' → ') : shortMessage(e), data: revert }
  }
}
