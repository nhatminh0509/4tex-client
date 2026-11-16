import { sliceHex, type Abi, type Address, type Hex, type PublicClient } from 'viem'
import { decodeRevert, revertDataOf, type RevertFrame } from '../v4/errors'
import { abiFromSignatures } from './decode'
import { lookupSignatures } from './signatures'

/**
 * Decodes revert data into frames (outermost first) with the known Uniswap errors and every resolved ABI.
 * When the innermost error is still unknown, its selector is looked up in the signature databases and the
 * frame is marked `guessed`.
 */
export async function decodeRevertWithGuess(
  data: Hex,
  abis: Abi[],
  opts: { signal?: AbortSignal; lookup?: typeof lookupSignatures } = {},
): Promise<(RevertFrame & { guessed?: boolean })[]> {
  const frames = decodeRevert(data, abis)
  const last = frames[frames.length - 1]
  if (!last?.name.startsWith('unknown error') || last.raw.length < 10) return frames
  const selector = sliceHex(last.raw, 0, 4)
  const sigs = await (opts.lookup ?? lookupSignatures)({ selectors: [selector] }, { signal: opts.signal }).catch(() => new Map())
  const candidates = sigs.get(selector.toLowerCase() as Hex)
  if (!candidates?.length) return frames
  const guessed = decodeRevert(last.raw, [abiFromSignatures(candidates, 'error')])
  if (guessed[0]?.name.startsWith('unknown error')) return frames
  return [...frames.slice(0, -1), ...guessed.map((f, i) => ({ ...f, ...(i === 0 ? { target: last.target, calledSelector: last.calledSelector } : {}), guessed: true }))]
}

export type ReplayResult = { kind: 'reverted'; data: Hex } | { kind: 'not-reverted' | 'no-data'; note: string }

/**
 * Replays a reverted transaction on the state before its block to recover the revert data. The result is
 * only as good as that state: an earlier transaction in the same block can make the replay behave
 * differently, which this reports instead of guessing.
 */
export async function replayRevert(
  client: Pick<PublicClient, 'call'>,
  tx: { from: Address; to: Address | null; input: Hex; value: bigint; gas: bigint; blockNumber: bigint | null },
): Promise<ReplayResult> {
  if (!tx.to || tx.blockNumber === null) return { kind: 'no-data', note: 'Revert reason unavailable.' }
  try {
    await client.call({ account: tx.from, to: tx.to, data: tx.input, value: tx.value, gas: tx.gas, blockNumber: tx.blockNumber - 1n })
    return { kind: 'not-reverted', note: 'Replaying on the state before this block did not revert (an earlier transaction in the block changed the outcome). Load the trace for the actual reason.' }
  } catch (err) {
    const data = revertDataOf(err)
    if (data) return { kind: 'reverted', data }
    return { kind: 'no-data', note: 'Revert reason unavailable: the RPC returned no revert data when replaying (it may not keep the historical state).' }
  }
}
