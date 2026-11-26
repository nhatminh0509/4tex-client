import { describe, expect, it } from 'vitest'
import type { Address, Hex } from 'viem'
import { simulateTx, traceCallOf, type SimulateTxClient } from './simulate-tx'
import type { SimulationQuery } from '../lib/simulation-query'

const FROM: Address = '0x1111111111111111111111111111111111111111'
const TOKEN: Address = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const TRANSFER_TOPIC: Hex = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const TX_HASH: Hex = `0x${'ab'.repeat(32)}`
const BLOCK_HASH: Hex = `0x${'cd'.repeat(32)}`

const sim: SimulationQuery = { from: FROM, to: TOKEN, data: '0xa9059cbb', value: 0n, block: 100n }

const rpcTx = {
  hash: TX_HASH, from: FROM.toLowerCase(), to: TOKEN.toLowerCase(), input: '0xa9059cbb', value: '0x0', gas: '0x1c9c380', nonce: '0x7',
  type: '0x2', maxFeePerGas: '0x0', maxPriorityFeePerGas: '0x0', blockHash: BLOCK_HASH, blockNumber: '0x65', transactionIndex: '0x0',
  chainId: '0x2105', accessList: [], r: '0x0', s: '0x0', v: '0x0', yParity: '0x0',
}

/** A node whose eth_simulateV1 answers with one block holding `call`; it records what it was asked. */
function node(call: Record<string, unknown>, transactions: unknown[] = [rpcTx]) {
  const seen: { method: string; params: unknown[] }[] = []
  const client: SimulateTxClient = {
    request: (async (args: { method: string; params: unknown[] }) => {
      seen.push(args)
      return [{
        number: '0x65', hash: BLOCK_HASH, parentHash: `0x${'00'.repeat(32)}`, timestamp: '0x6560f000', baseFeePerGas: '0x0',
        gasLimit: '0x1c9c380', gasUsed: '0xb13f', miner: '0x0000000000000000000000000000000000000000', transactions, calls: [call],
      }]
    }) as never,
    getBlock: async () => ({ number: 100n, baseFeePerGas: 5_000_000n }),
  }
  return { client, seen }
}

describe('simulateTx', () => {
  it('shapes a successful call as a mined transaction with its logs, priced at the base block fee', async () => {
    const { client, seen } = node({
      status: '0x1', gasUsed: '0xb13f', returnData: '0x01',
      logs: [{ address: TOKEN.toLowerCase(), topics: [TRANSFER_TOPIC], data: '0x', logIndex: '0x0' }],
    })
    const { loaded, replay, baseBlock } = await simulateTx(client, sim)
    expect(seen[0].method).toBe('eth_simulateV1')
    expect(seen[0].params[1]).toBe('0x64')
    expect((seen[0].params[0] as { returnFullTransactions?: boolean }).returnFullTransactions).toBe(true)
    expect(baseBlock).toBe(100n)
    expect(loaded.source).toBe('eth_simulateV1')
    expect(loaded.tx.hash).toBe(TX_HASH)
    expect(loaded.tx.nonce).toBe(7)
    expect(loaded.receipt.status).toBe('success')
    expect(loaded.receipt.gasUsed).toBe(0xb13fn)
    expect(loaded.receipt.effectiveGasPrice).toBe(5_000_000n)
    expect(loaded.receipt.logs).toHaveLength(1)
    expect(loaded.receipt.logs[0].transactionHash).toBe(TX_HASH)
    expect(loaded.block?.baseFeePerGas).toBe(5_000_000n)
    expect(replay.kind).toBe('not-reverted')
  })

  it('gives the revert data of a call that reverted, for the revert reason', async () => {
    const data: Hex = '0x08c379a0'
    const { client } = node({ status: '0x0', gasUsed: '0x5208', logs: [], error: { code: 3, message: 'execution reverted', data } })
    const { loaded, replay } = await simulateTx(client, sim)
    expect(loaded.receipt.status).toBe('reverted')
    expect(replay).toEqual({ kind: 'reverted', data })
  })

  it('says why when a revert has no data', async () => {
    const { client } = node({ status: '0x0', gasUsed: '0x5208', logs: [], error: { code: -32015, message: 'out of gas' } })
    expect((await simulateTx(client, sim)).replay).toEqual({ kind: 'no-data', note: 'out of gas' })
  })

  it('builds the transaction from the call when the node gives only its hash', async () => {
    const { client } = node({ status: '0x1', gasUsed: '0x5208', logs: [] }, [TX_HASH])
    const { loaded } = await simulateTx(client, sim)
    expect(loaded.tx.hash).toBe(TX_HASH)
    expect(loaded.tx.from).toBe(FROM)
    expect(loaded.tx.to).toBe(TOKEN)
    expect(loaded.tx.input).toBe('0xa9059cbb')
  })

  it('fails when the node returns no simulated call', async () => {
    const client: SimulateTxClient = { request: (async () => []) as never, getBlock: async () => ({ number: 1n, baseFeePerGas: null }) }
    await expect(simulateTx(client, sim)).rejects.toThrow('no result for eth_simulateV1')
  })
})

describe('traceCallOf', () => {
  it('traces the same call, on the same block, with the same overrides', () => {
    const request = traceCallOf({ ...sim, value: 2n, overrides: [{ address: FROM, balance: 10n }] })
    expect(request).toEqual({
      call: { from: FROM, to: TOKEN, data: '0xa9059cbb', value: '0x2' },
      block: '0x64',
      stateOverrides: { [FROM]: { balance: '0xa' } },
    })
  })
})
