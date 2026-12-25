import { describe, expect, it } from 'vitest'
import { concat, encodeFunctionData, getAddress, parseAbi, parseAbiItem, type AbiFunction } from 'viem'
import { argumentCalls, editableCall, encodeTexts, replaceArgumentCall } from './argument-calls'
import { decodeCall } from './decode'

const TOKEN = getAddress('0x00000000000000000000000000000000000000c1')
const VAULT = getAddress('0x00000000000000000000000000000000000000d2')
const USER = getAddress('0x00000000000000000000000000000000000000aa')
const erc20 = parseAbi(['function transfer(address to, uint256 amount) returns (bool)'])
const transfer = (amount: bigint) => encodeFunctionData({ abi: erc20, functionName: 'transfer', args: [USER, amount] })
const makeCalls = parseAbiItem('function makeCalls(address[] targets_, uint256[] msgValues_, bytes[] callDatas_)') as AbiFunction
const aggregate = parseAbiItem('function aggregate((address target, bytes callData)[] calls)') as AbiFunction

describe('argumentCalls', () => {
  it('finds each payload with the target at its position', () => {
    expect(argumentCalls(makeCalls.inputs, [JSON.stringify([TOKEN, VAULT]), '["0","0"]', JSON.stringify(['0x', transfer(5n)])])).toEqual([
      { index: 2, path: [1], label: 'callDatas_[1]', data: transfer(5n), target: VAULT },
    ])
  })

  it('still finds them while another field is empty or invalid', () => {
    const found = argumentCalls(makeCalls.inputs, ['["0x12', '', JSON.stringify([transfer(5n)])])
    expect(found.map((c) => [c.label, c.target])).toEqual([['callDatas_[0]', undefined]])
  })

  it('looks inside tuples, written as arrays or objects', () => {
    for (const call of [[TOKEN, transfer(5n)], { target: TOKEN, callData: transfer(5n) }]) {
      expect(argumentCalls(aggregate.inputs, [JSON.stringify([call])])).toMatchObject([{ label: 'calls[0].callData', data: transfer(5n), target: TOKEN }])
    }
  })

  it('ignores arguments that carry no calldata', () => {
    const f = parseAbiItem('function f(address to, bytes data, bytes32 id)') as AbiFunction
    expect(argumentCalls(f.inputs, [TOKEN, '0x', `0x${'11'.repeat(32)}`])).toEqual([])
    expect(argumentCalls(f.inputs, ['', '', ''])).toEqual([])
  })
})

describe('replaceArgumentCall', () => {
  it('replaces only the edited payload', () => {
    const texts = [JSON.stringify([TOKEN, VAULT]), '[0, 0]', JSON.stringify([transfer(1n), transfer(2n)])]
    const next = replaceArgumentCall(makeCalls.inputs, texts, argumentCalls(makeCalls.inputs, texts)[1], transfer(9n))
    expect(next).toEqual([texts[0], texts[1], JSON.stringify([transfer(1n), transfer(9n)])])
  })

  it('replaces a payload inside a tuple', () => {
    for (const call of [[TOKEN, transfer(5n)], { target: TOKEN, callData: transfer(5n) }]) {
      const texts = [JSON.stringify([call])]
      const next = replaceArgumentCall(aggregate.inputs, texts, argumentCalls(aggregate.inputs, texts)[0], transfer(9n))
      expect(encodeTexts(aggregate, next)).toBe(encodeFunctionData({ abi: [aggregate], args: [[{ target: TOKEN, callData: transfer(9n) }]] }))
    }
  })
})

describe('editableCall', () => {
  it('gives texts that encode an edited call', () => {
    const editable = editableCall(decodeCall(erc20, transfer(5n), 'user')!, transfer(5n))!
    expect(editable.texts).toEqual([USER, '5'])
    expect(encodeTexts(editable.fn, [USER, '9'])).toBe(transfer(9n))
  })

  it('refuses a call with bytes that an edit would drop', () => {
    const data = concat([transfer(5n), `0x${'ab'.repeat(32)}`])
    expect(editableCall(decodeCall(erc20, data, 'user')!, data)).toBeUndefined()
  })
})
