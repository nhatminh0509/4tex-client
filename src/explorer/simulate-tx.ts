import {
  formatBlock, formatTransaction, formatTransactionReceipt, isHex, toHex, zeroAddress,
  type Block, type Hex, type RpcBlock, type RpcLog, type RpcTransaction, type RpcTransactionReceipt,
} from 'viem'
import type { DappTransaction } from '../bridge/simulate'
import type { SimulationQuery } from '../lib/simulation-query'
import type { LoadedTx } from './load-tx'
import type { ReplayResult } from './revert'
import { blockTagOf, callObjectOf, simulateV1Params, stateOverridesOf } from './simulate-events'
import type { TraceCall } from './trace'

// A simulated call shown as a transaction. eth_simulateV1 runs the call in a block on top of the chosen one and returns
// that block, the transaction it made, and the call's status, gas used, logs and revert data: enough for the same
// receipt-shaped data the explorer shows for a mined transaction. Nothing is sent.

/** The call of a simulation as eth_call and eth_simulateV1 take it. */
export const txOfSimulation = (sim: SimulationQuery): DappTransaction => ({
  to: sim.to,
  data: sim.data,
  value: sim.value !== undefined ? toHex(sim.value) : undefined,
  gas: sim.gas !== undefined ? toHex(sim.gas) : undefined,
})

/** The call of a simulation for debug_traceCall: on top of the same block, with the same state overrides. */
export const traceCallOf = (sim: SimulationQuery): TraceCall => ({
  call: callObjectOf(sim.from, txOfSimulation(sim)),
  block: blockTagOf(sim.block),
  ...(sim.overrides?.length ? { stateOverrides: stateOverridesOf(sim.overrides) } : {}),
})

/** One call's result in an eth_simulateV1 block. */
type SimCall = { status: Hex; returnData?: Hex; gasUsed: Hex; logs?: RpcLog[]; error?: { code?: number; message?: string; data?: Hex } }
type SimBlock = RpcBlock & { calls?: SimCall[] }

/** The client a simulation needs: eth_simulateV1 through `request`, and the block it runs on top of. */
export type SimulateTxClient = {
  request: (args: never) => Promise<unknown>
  getBlock: (args: { blockNumber?: bigint }) => Promise<Pick<Block, 'number' | 'baseFeePerGas'>>
}

export type SimulatedTx = {
  /** The simulated transaction in the shape of a mined one, from `eth_simulateV1`. */
  loaded: Extract<LoadedTx, { kind: 'mined' }>
  /** What the call reverted with, for the revert reason; a call that succeeded did not revert. */
  replay: ReplayResult
  /** The block the call ran on top of. */
  baseBlock: bigint
}

/**
 * Runs a simulation with eth_simulateV1 and shapes the result as a mined transaction: its transaction, a receipt built
 * from the call's status, gas used and logs, and the simulated block. The fee is priced at the base fee of the block
 * it runs on top of, since a simulation without validation pays none.
 */
export async function simulateTx(client: SimulateTxClient, sim: SimulationQuery): Promise<SimulatedTx> {
  const base = await client.getBlock(sim.block !== undefined ? { blockNumber: sim.block } : {})
  const baseBlock = base.number ?? sim.block ?? 0n
  const request = client.request as unknown as (args: { method: string; params: unknown[] }) => Promise<unknown>
  const blocks = await request({
    method: 'eth_simulateV1',
    params: simulateV1Params(sim.from, txOfSimulation(sim), baseBlock, sim.overrides ?? [], true),
  }) as SimBlock[] | null
  const rpcBlock = blocks?.[0]
  const call = rpcBlock?.calls?.[0]
  if (!rpcBlock || !call) throw new Error('The node returned no result for eth_simulateV1.')

  const gasPrice = base.baseFeePerGas ?? 0n
  const first = rpcBlock.transactions?.[0]
  // A node that ignores returnFullTransactions gives only the hash: the transaction is then built from the call.
  const rpcTx: RpcTransaction = typeof first === 'object' && first ? first as RpcTransaction : {
    hash: (typeof first === 'string' ? first : `0x${'0'.repeat(64)}`) as Hex,
    from: sim.from ?? zeroAddress,
    to: sim.to ?? null,
    input: sim.data ?? '0x',
    value: toHex(sim.value ?? 0n),
    gas: sim.gas !== undefined ? toHex(sim.gas) : call.gasUsed,
    nonce: '0x0',
    type: '0x2',
    maxFeePerGas: toHex(gasPrice),
    maxPriorityFeePerGas: '0x0',
    blockHash: rpcBlock.hash,
    blockNumber: rpcBlock.number,
    transactionIndex: '0x0',
    chainId: '0x0',
    accessList: [],
    r: '0x0', s: '0x0', v: '0x0', yParity: '0x0',
  } as unknown as RpcTransaction
  const tx = formatTransaction(rpcTx)

  const rpcReceipt = {
    blockHash: rpcBlock.hash,
    blockNumber: rpcBlock.number,
    contractAddress: null,
    cumulativeGasUsed: call.gasUsed,
    effectiveGasPrice: toHex(gasPrice),
    from: tx.from,
    gasUsed: call.gasUsed,
    logs: (call.logs ?? []).map((log, i) => ({ ...log, logIndex: log.logIndex ?? toHex(i), transactionHash: tx.hash, transactionIndex: '0x0', blockHash: rpcBlock.hash, blockNumber: rpcBlock.number, removed: false })),
    logsBloom: '0x',
    status: call.status,
    to: tx.to ?? null,
    transactionHash: tx.hash,
    transactionIndex: '0x0',
    type: rpcTx.type ?? '0x2',
  } as unknown as RpcTransactionReceipt
  const receipt = formatTransactionReceipt(rpcReceipt)

  // The simulated block's own base fee can be zero without validation; the fee shown is priced at the base block's.
  const block = { ...formatBlock({ ...rpcBlock, transactions: [] }), baseFeePerGas: base.baseFeePerGas ?? null } as Block

  const errorData = call.error?.data
  const replay: ReplayResult = receipt.status === 'success'
    ? { kind: 'not-reverted', note: '' }
    : errorData && isHex(errorData) && errorData !== '0x'
      ? { kind: 'reverted', data: errorData }
      : { kind: 'no-data', note: call.error?.message ?? 'Reverted with empty data.' }

  return { loaded: { kind: 'mined', tx, receipt, block, source: 'eth_simulateV1' }, replay, baseBlock }
}

