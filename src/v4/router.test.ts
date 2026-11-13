import { describe, expect, it } from 'vitest'
import { decodeAbiParameters, getAddress, sliceHex, zeroAddress, type Hex } from 'viem'
import { applySlippage, encodeV4Swap, type SwapRequest } from './router'

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
const USER = getAddress('0x00000000000000000000000000000000000000aa')
const key = { currency0: zeroAddress, currency1: USDC, fee: 500, tickSpacing: 10, hooks: zeroAddress } as const

const base: SwapRequest = { poolKey: key, zeroForOne: true, mode: 'exactIn', amount: 10n ** 17n, limit: 290_000_000n, hookData: '0x1234', recipient: USER }

const decodeV4 = (input: Hex) => decodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], input)
const SINGLE = [{
  type: 'tuple',
  components: [
    { name: 'poolKey', type: 'tuple', components: [
      { name: 'currency0', type: 'address' }, { name: 'currency1', type: 'address' }, { name: 'fee', type: 'uint24' },
      { name: 'tickSpacing', type: 'int24' }, { name: 'hooks', type: 'address' },
    ] },
    { name: 'zeroForOne', type: 'bool' },
    { name: 'a', type: 'uint128' },
    { name: 'b', type: 'uint128' },
    { name: 'hookData', type: 'bytes' },
  ],
}] as const
const CA = [{ type: 'address' }, { type: 'uint256' }] as const

describe('encodeV4Swap', () => {
  it('encodes native exact input as V4_SWAP (swap, settle-all, take-all) plus SWEEP of leftover ETH', () => {
    const out = encodeV4Swap(base)
    expect(out.commands).toBe('0x1004')
    expect(out.inputs).toHaveLength(2)
    expect(out.value).toBe(10n ** 17n)

    const [actions, params] = decodeV4(out.inputs[0])
    expect(actions).toBe('0x060c0f')
    const [swap] = decodeAbiParameters(SINGLE, params[0])
    expect(swap.poolKey.currency1).toBe(USDC)
    expect(swap.zeroForOne).toBe(true)
    expect(swap.a).toBe(10n ** 17n)
    expect(swap.b).toBe(290_000_000n)
    expect(swap.hookData).toBe('0x1234')
    expect(decodeAbiParameters(CA, params[1])).toEqual([zeroAddress, 10n ** 17n])
    expect(decodeAbiParameters(CA, params[2])).toEqual([USDC, 290_000_000n])
  })

  it('has no minHopPriceX36 field (five-field struct for the original router)', () => {
    const [, params] = decodeV4(encodeV4Swap(base).inputs[0])
    // tuple offset + 5 pool key words + zeroForOne + a + b + hookData offset + length + data = 12 words
    expect((params[0].length - 2) / 64).toBe(12)
  })

  it('appends SWEEP for native exact output and sends the maximum in', () => {
    const out = encodeV4Swap({ ...base, mode: 'exactOut', amount: 300_000_000n, limit: 2n * 10n ** 17n })
    expect(out.commands).toBe('0x1004')
    expect(out.value).toBe(2n * 10n ** 17n)
    const [actions, params] = decodeV4(out.inputs[0])
    expect(sliceHex(actions, 0, 1)).toBe('0x08')
    expect(decodeAbiParameters(CA, params[1])).toEqual([zeroAddress, 2n * 10n ** 17n])
    expect(decodeAbiParameters(CA, params[2])).toEqual([USDC, 300_000_000n])
    expect(decodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint256' }], out.inputs[1])).toEqual([zeroAddress, USER, 0n])
  })

  it('sends no value and no SWEEP for ERC20 input', () => {
    for (const mode of ['exactIn', 'exactOut'] as const) {
      const out = encodeV4Swap({ ...base, zeroForOne: false, mode })
      expect(out.commands).toBe('0x10')
      expect(out.value).toBe(0n)
      const [, params] = decodeV4(out.inputs[0])
      expect(decodeAbiParameters(CA, params[1])[0]).toBe(USDC)
    }
  })
})

describe('applySlippage', () => {
  it('lowers min out for exact input and raises max in for exact output', () => {
    expect(applySlippage(10_000n, 'exactIn', 50)).toBe(9_950n)
    expect(applySlippage(10_000n, 'exactOut', 50)).toBe(10_050n)
    expect(applySlippage(3n, 'exactOut', 50)).toBe(4n)
  })
})
