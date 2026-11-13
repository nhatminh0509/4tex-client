import { describe, expect, it } from 'vitest'
import { decodeAbiParameters, getAddress, parseEther, sliceHex, zeroAddress, type Hex } from 'viem'
import { buildSwapPlan, type SwapIntent } from './swap'
import type { PoolRef } from './pool-ref'

const WETH = getAddress('0x4200000000000000000000000000000000000006')
const USDC = getAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
const POOL = getAddress('0xd0b53D9277642d899DF5C87A3966A349A798F224')
const USER = getAddress('0x00000000000000000000000000000000000000aa')
const ONE = getAddress('0x0000000000000000000000000000000000000001')
const TWO = getAddress('0x0000000000000000000000000000000000000002')
const base = { chainId: 8453, token0: { address: WETH, symbol: 'WETH', decimals: 18 }, token1: { address: USDC, symbol: 'USDC', decimals: 6 }, source: 'test' }
const v3: PoolRef = { ...base, version: 'v3', id: POOL, fee: 500, tickSpacing: 10 }
const v2: PoolRef = { ...base, version: 'v2', id: POOL }

const intent = (o: Partial<SwapIntent>): SwapIntent => ({
  zeroForOne: true, mode: 'exactIn', amount: parseEther('1'), limit: 1_900_000_000n, hookData: '0x',
  recipient: USER, payNative: false, receiveNative: false, ...o,
})

const V3_IN = [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'bytes' }, { type: 'bool' }] as const
const V2_IN = [{ type: 'address' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'address[]' }, { type: 'bool' }] as const
const ADDR_UINT = [{ type: 'address' }, { type: 'uint256' }] as const
const bytesOf = (h: Hex) => (h.length - 2) / 2

describe('buildSwapPlan for v3', () => {
  it('ERC20 exact input: one V3_SWAP_EXACT_IN paid by the user, sent to msg.sender', () => {
    const p = buildSwapPlan(v3, intent({}))
    expect(p.commands).toBe('0x00')
    expect(p.value).toBe(0n)
    const [recipient, amount, limit, path, payerIsUser] = decodeAbiParameters(V3_IN, p.inputs[0])
    expect([recipient, amount, limit, payerIsUser]).toEqual([ONE, parseEther('1'), 1_900_000_000n, true])
    expect(bytesOf(path)).toBe(43)
    expect(getAddress(sliceHex(path, 0, 20))).toBe(WETH)
    expect(sliceHex(path, 20, 23)).toBe('0x0001f4')
    expect(getAddress(sliceHex(path, 23, 43))).toBe(USDC)
  })

  it('exact output encodes the path from the output token back to the input token', () => {
    const p = buildSwapPlan(v3, intent({ mode: 'exactOut', amount: 2_000_000_000n, limit: parseEther('1.1') }))
    expect(p.commands).toBe('0x01')
    const [, , , path] = decodeAbiParameters(V3_IN, p.inputs[0])
    expect(getAddress(sliceHex(path, 0, 20))).toBe(USDC)
    expect(getAddress(sliceHex(path, 23, 43))).toBe(WETH)
  })

  it('pay native, exact output: wrap the maximum, router pays, unwrap the leftover to the user', () => {
    const p = buildSwapPlan(v3, intent({ mode: 'exactOut', amount: 2_000_000_000n, limit: parseEther('1.1'), payNative: true }))
    expect(p.commands).toBe('0x0b010c')
    expect(p.value).toBe(parseEther('1.1'))
    expect(decodeAbiParameters(ADDR_UINT, p.inputs[0])).toEqual([TWO, parseEther('1.1')])
    expect(decodeAbiParameters(V3_IN, p.inputs[1])[4]).toBe(false)
    expect(decodeAbiParameters(ADDR_UINT, p.inputs[2])).toEqual([ONE, 0n])
  })

  it('receive native: swap to the router, then unwrap the minimum to the user', () => {
    const p = buildSwapPlan(v3, intent({ zeroForOne: false, amount: 2_000_000_000n, limit: parseEther('0.9'), receiveNative: true }))
    expect(p.commands).toBe('0x000c')
    expect(p.value).toBe(0n)
    expect(decodeAbiParameters(V3_IN, p.inputs[0])[0]).toBe(TWO)
    expect(decodeAbiParameters(ADDR_UINT, p.inputs[1])).toEqual([ONE, parseEther('0.9')])
  })
})

describe('buildSwapPlan for v2', () => {
  it('uses V2 commands with an address[] path in both modes', () => {
    const exactIn = buildSwapPlan(v2, intent({}))
    expect(exactIn.commands).toBe('0x08')
    expect(decodeAbiParameters(V2_IN, exactIn.inputs[0])[3]).toEqual([WETH, USDC])
    const exactOut = buildSwapPlan(v2, intent({ mode: 'exactOut', zeroForOne: false, amount: parseEther('1'), limit: 2_100_000_000n }))
    expect(exactOut.commands).toBe('0x09')
    expect(decodeAbiParameters(V2_IN, exactOut.inputs[0])[3]).toEqual([USDC, WETH])
  })

  it('pay native exact input wraps exactly the input', () => {
    const p = buildSwapPlan(v2, intent({ payNative: true }))
    expect(p.commands).toBe('0x0b080c')
    expect(p.value).toBe(parseEther('1'))
  })

  it('refuses native on both sides', () => {
    expect(() => buildSwapPlan(v2, intent({ payNative: true, receiveNative: true }))).toThrow()
  })
})

void zeroAddress
