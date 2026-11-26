import { describe, expect, it } from 'vitest'
import { parseAbi, toEventSelector, type Address, type Hex } from 'viem'
import { decodeSimulatedEvents, simulateEvents, type SimulateRequestClient } from './simulate-events'
import type { DecodeDeps } from './decode'

const TOKEN: Address = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const FROM: Address = '0x1111111111111111111111111111111111111111'
const TO: Address = '0x2222222222222222222222222222222222222222'
const TRANSFER_TOPIC: Hex = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const pad = (a: Address): Hex => `0x${'0'.repeat(24)}${a.slice(2).toLowerCase()}`

const erc20 = parseAbi(['event Transfer(address indexed from, address indexed to, uint256 value)'])

/** A client whose eth_simulateV1 answers with the given calls; it records what it was asked. */
function clientReturning(calls: unknown[] | Error) {
  const seen: { method: string; params: unknown[] }[] = []
  const client: SimulateRequestClient = {
    request: (async (args: { method: string; params: unknown[] }) => {
      seen.push(args)
      if (calls instanceof Error) throw calls
      return [{ calls }]
    }) as never,
  }
  return { client, seen }
}

/** Deps that read no explorer and no signature database, so the decoding is local. */
const offline = { client: {} as never, sources: [], lookup: async () => new Map() } as DecodeDeps

describe('simulateEvents', () => {
  it('returns the logs of the call, in order', async () => {
    const { client } = clientReturning([{
      status: '0x1',
      logs: [{ address: TOKEN, topics: [TRANSFER_TOPIC, pad(FROM), pad(TO)], data: '0x' + '0'.repeat(61) + '3e8' }],
    }])
    const result = await simulateEvents(client, FROM, { to: TOKEN, data: '0xa9059cbb' }, undefined)
    expect(result.status).toBe('ok')
    if (result.status !== 'ok') return
    expect(result.events).toHaveLength(1)
    expect(result.events[0]).toMatchObject({ logIndex: 0, address: TOKEN, topics: [TRANSFER_TOPIC, pad(FROM), pad(TO)] })
  })

  it('shows no events for a call that reverted', async () => {
    const { client } = clientReturning([{ status: '0x0', logs: [] }])
    const result = await simulateEvents(client, FROM, { to: TOKEN, data: '0xa9059cbb' }, undefined)
    expect(result).toEqual({ status: 'ok', events: [] })
  })

  it('runs the same call and overrides as the eth_call, on the chosen block', async () => {
    const { client, seen } = clientReturning([{ status: '0x1', logs: [] }])
    await simulateEvents(client, FROM, { to: TOKEN, data: '0xa9059cbb', value: '0x1' }, 123n, [
      { address: TO, balance: 5n, stateDiff: [{ slot: '0x01', value: '0x02' }] },
    ])
    expect(seen).toHaveLength(1)
    expect(seen[0].method).toBe('eth_simulateV1')
    const [body, block] = seen[0].params as [{ blockStateCalls: { stateOverrides: Record<string, unknown>; calls: Record<string, unknown>[] }[] }, string]
    expect(block).toBe('0x7b')
    expect(body.blockStateCalls[0].calls[0]).toEqual({ from: FROM, to: TOKEN, data: '0xa9059cbb', value: '0x1' })
    expect(body.blockStateCalls[0].stateOverrides[TO]).toEqual({ balance: '0x5', stateDiff: { '0x01': '0x02' } })
  })

  it('is unavailable when the node does not have eth_simulateV1', async () => {
    const { client } = clientReturning(new Error('Method not found'))
    const result = await simulateEvents(client, FROM, { to: TOKEN, data: '0xa9059cbb' }, undefined)
    expect(result).toEqual({ status: 'unavailable', reason: 'Method not found' })
  })
})

describe('decodeSimulatedEvents', () => {
  const logs = [{ logIndex: 0, address: TOKEN, topics: [TRANSFER_TOPIC, pad(FROM), pad(TO)] as Hex[], data: ('0x' + '0'.repeat(61) + '3e8') as Hex }]

  it('decodes an event with the ABI pasted in the Simulator', async () => {
    const [log] = await decodeSimulatedEvents(offline, 8453, logs, undefined, [erc20])
    expect(log.decoded?.name).toBe('Transfer')
    expect(log.decoded?.source).toBe('user')
    expect(log.decoded?.params.map((p) => String(p.value))).toEqual([FROM, TO, '1000'])
  })

  it('names an event the ABIs do not know from public signatures, as the explorer does', async () => {
    const topic = toEventSelector('Ping(uint256)')
    const pingLogs = [{ logIndex: 0, address: TOKEN, topics: [topic] as Hex[], data: ('0x' + '0'.repeat(63) + '7') as Hex }]
    const withSignatures = { ...offline, lookup: async () => new Map([[topic, ['Ping(uint256)']]]) } as DecodeDeps
    const [log] = await decodeSimulatedEvents(withSignatures, 8453, pingLogs, undefined, [])
    expect(log.decoded?.name).toBe('Ping')
    expect(log.decoded?.source).toBe('guessed')
  })

  it('leaves a log undecoded when no ABI or signature knows it', async () => {
    const pingLogs = [{ logIndex: 0, address: TOKEN, topics: [toEventSelector('Ping(uint256)')] as Hex[], data: '0x' as Hex }]
    const [log] = await decodeSimulatedEvents(offline, 8453, pingLogs, undefined, [])
    expect(log.decoded).toBeUndefined()
  })
})
