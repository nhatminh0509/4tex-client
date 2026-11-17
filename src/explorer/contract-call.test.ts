import { describe, expect, it } from 'vitest'
import { BaseError, encodeErrorResult, encodeFunctionData, encodeFunctionResult, parseAbi, type AbiFunction, type Address, type Hex } from 'viem'
import { callFunction, contractFunctions, functionSignature, matchCalldata } from './contract-call'
import type { SimClient } from '../bridge/simulate'

const TOKEN = '0x00000000000000000000000000000000000000cc' as Address
const FROM = '0x00000000000000000000000000000000000000aa' as Address
const abi = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
  'function name() pure returns (string)',
  'function transfer(address to, uint256 amount) returns (bool)',
  'function deposit() payable',
  'function safeTransferFrom(address from, address to, uint256 id)',
  'function safeTransferFrom(address from, address to, uint256 id, bytes data)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
])
const fn = (name: string) => abi.find((i) => i.type === 'function' && i.name === name) as AbiFunction

describe('contractFunctions', () => {
  it('splits reads from writes, sorted by name, keeping overloads apart', () => {
    const { read, write } = contractFunctions(abi)
    expect(read.map(functionSignature)).toEqual(['balanceOf(address)', 'name()'])
    expect(write.map((f) => f.name)).toEqual(['deposit', 'safeTransferFrom', 'safeTransferFrom', 'transfer'])
    expect(write.filter((f) => f.name === 'safeTransferFrom').map((f) => f.inputs.length)).toEqual([3, 4])
  })

  it('handles a missing ABI and duplicated entries', () => {
    expect(contractFunctions(undefined)).toEqual({ read: [], write: [] })
    expect(contractFunctions([...abi, fn('transfer')]).write).toHaveLength(4)
  })
})

describe('callFunction', () => {
  function client(call: SimClient['call']) {
    const calls: unknown[] = []
    const c: SimClient = { call: (async (a: unknown) => { calls.push(a); return call(a as never) }) as SimClient['call'], estimateGas: async () => 30000n }
    return { c, calls }
  }

  it('reads with the encoded arguments and decodes the outputs', async () => {
    const returned = encodeFunctionResult({ abi: [fn('balanceOf')], functionName: 'balanceOf', result: 42n as never })
    const { c, calls } = client(async () => ({ data: returned }))
    const outcome = await callFunction(c, TOKEN, fn('balanceOf'), [FROM])
    expect(outcome).toMatchObject({ status: 'success', returnData: returned, outputs: [{ name: 'arg0', type: 'uint256', value: 42n }] })
    expect(calls[0]).toMatchObject({ account: undefined, to: TOKEN, data: expect.stringMatching(/^0x70a08231/) })
  })

  it('simulates a write from an address with a value', async () => {
    const { c, calls } = client(async () => ({ data: '0x' }))
    const outcome = await callFunction(c, TOKEN, fn('deposit'), [], { from: FROM, value: 10n ** 18n })
    expect(outcome).toEqual({ status: 'success', returnData: '0x', outputs: undefined, gas: 30000n })
    expect(calls[0]).toMatchObject({ account: FROM, value: 10n ** 18n, data: '0xd0e30db0' })
  })

  it('reports a revert with its decoded reason', async () => {
    const data = encodeErrorResult({ abi: parseAbi(['error Error(string)']), errorName: 'Error', args: ['no balance'] })
    const { c } = client(async () => { throw Object.assign(new BaseError('reverted'), { data }) })
    expect(await callFunction(c, TOKEN, fn('transfer'), [FROM, 1n], { from: FROM })).toEqual({ status: 'reverted', reason: 'Error(no balance)', data })
  })
})

describe('matchCalldata', () => {
  const transfer = fn('transfer')
  const data = encodeFunctionData({ abi: [transfer], functionName: 'transfer', args: [TOKEN, 5n] })

  it('finds the function by its selector and decodes its arguments', () => {
    const match = matchCalldata(contractFunctions(abi).write, data)
    expect(match).toEqual({ fn: transfer, args: [TOKEN, 5n] })
  })

  it('says when no function has the selector or the arguments do not fit', () => {
    expect(matchCalldata(contractFunctions(abi).write, '0x12345678')).toEqual({ error: 'No function of this contract has the selector 0x12345678.' })
    const short = `${data.slice(0, 10)}${'00'.repeat(4)}` as Hex
    expect(matchCalldata([transfer], short)).toEqual({ error: 'The arguments do not fit transfer(address,uint256).' })
  })
})
