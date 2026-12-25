import { isHex, type Address, type Hex } from 'viem'
import { decodeRevertWithGuess } from '../explorer/revert'
import { callObjectOf, type SimulateRequestClient } from '../explorer/simulate-events'
import { formatFrame } from '../v4/errors'
import { simulateTransaction, type DappTransaction, type SimClient, type SimulationOutcome } from './simulate'

// Simulates several transactions one on top of the other, so a swap sees the approval sent just before it.

/** One call's result as eth_simulateV1 returns it. */
type RpcCall = { status?: Hex; returnData?: Hex; gasUsed?: Hex; error?: { message?: string; data?: unknown } }

async function outcomeOf(call: RpcCall): Promise<SimulationOutcome> {
  if (call.status === '0x1') {
    return { status: 'success', returnData: call.returnData ?? '0x', gas: call.gasUsed ? BigInt(call.gasUsed) : undefined }
  }
  const data = [call.error?.data, call.returnData].find((d): d is Hex => typeof d === 'string' && isHex(d) && d !== '0x')
  const frames = data ? await decodeRevertWithGuess(data, []).catch(() => []) : []
  return { status: 'reverted', reason: frames.length ? frames.map(formatFrame).join(' → ') : call.error?.message ?? 'Reverted with empty data.', data }
}

/**
 * The outcome of each transaction, in order. A node without eth_simulateV1 can only run the first one: the others
 * depend on what the ones before them change, so they are reported as not simulated rather than run on the wrong state.
 */
export async function simulateBatch(
  client: SimClient & SimulateRequestClient, from: Address, txs: DappTransaction[],
): Promise<SimulationOutcome[]> {
  let calls: RpcCall[] | undefined
  let problem = 'the node returned no result for each transaction'
  try {
    const request = client.request as unknown as (args: { method: string; params: unknown[] }) => Promise<unknown>
    const blocks = await request({
      method: 'eth_simulateV1',
      params: [{ blockStateCalls: [{ calls: txs.map((tx) => callObjectOf(from, tx)) }], validation: false }, 'latest'],
    })
    calls = (blocks as { calls?: RpcCall[] }[] | undefined)?.[0]?.calls
  } catch (e) {
    const err = e as { shortMessage?: unknown; message?: unknown } | undefined
    problem = String(err?.shortMessage ?? err?.message ?? e).split('\n')[0]
  }
  if (calls?.length === txs.length) return Promise.all(calls.map(outcomeOf))
  return Promise.all(txs.map((tx, index): Promise<SimulationOutcome> | SimulationOutcome => (index === 0
    ? simulateTransaction(client, from, tx)
    : { status: 'failed', reason: `Not simulated: it runs after the transactions before it, and eth_simulateV1 failed: ${problem}` })))
}
