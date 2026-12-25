import { describe, expect, it } from 'vitest'
import { encodeErrorResult, parseAbi, type Address } from 'viem'
import { simulateBatch } from './simulate-batch'

const FROM = '0x00000000000000000000000000000000000000Aa' as Address
const TXS = [{ to: '0x00000000000000000000000000000000000000bb', data: '0x01' }, { to: '0x00000000000000000000000000000000000000cc', value: '0x2' }]

type Client = Parameters<typeof simulateBatch>[0]
const clientOf = (request: (args: { method: string; params: unknown[] }) => Promise<unknown>) =>
  ({ request, call: async () => ({ data: '0x1234' }), estimateGas: async () => 21000n }) as unknown as Client

describe('simulateBatch', () => {
  it('runs every transaction in one block state, in order, from the given address', async () => {
    const seen: { method: string; params: unknown[] }[] = []
    const client = clientOf(async (args) => {
      seen.push(args)
      return [{ calls: [{ status: '0x1', returnData: '0x', gasUsed: '0x5208' }, { status: '0x1', returnData: '0xab', gasUsed: '0x1' }] }]
    })
    expect(await simulateBatch(client, FROM, TXS)).toEqual([
      { status: 'success', returnData: '0x', gas: 21000n },
      { status: 'success', returnData: '0xab', gas: 1n },
    ])
    expect(seen).toHaveLength(1)
    expect(seen[0].method).toBe('eth_simulateV1')
    expect(seen[0].params[0]).toMatchObject({ blockStateCalls: [{ calls: [{ from: FROM, ...TXS[0] }, { from: FROM, ...TXS[1] }] }] })
  })

  it('gives the decoded reason of a transaction that reverts', async () => {
    const data = encodeErrorResult({ abi: parseAbi(['error Error(string)']), args: ['no allowance'] })
    const client = clientOf(async () => [{ calls: [{ status: '0x1', returnData: '0x', gasUsed: '0x1' }, { status: '0x0', returnData: '0x', error: { message: 'execution reverted', data } }] }])
    const outcomes = await simulateBatch(client, FROM, TXS)
    expect(outcomes[1]).toMatchObject({ status: 'reverted', data })
    expect(outcomes[1].status === 'reverted' && outcomes[1].reason).toContain('no allowance')
  })

  it('does not run later transactions on the wrong state when the node cannot simulate a batch', async () => {
    const outcomes = await simulateBatch(clientOf(async () => { throw new Error('the method eth_simulateV1 does not exist') }), FROM, TXS)
    expect(outcomes[0]).toEqual({ status: 'success', returnData: '0x1234', gas: 21000n })
    expect(outcomes[1]).toMatchObject({ status: 'failed' })
    expect(outcomes[1].status === 'failed' && outcomes[1].reason).toContain('eth_simulateV1 does not exist')
  })
})
