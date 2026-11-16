import { describe, expect, it } from 'vitest'
import { concatHex, encodeAbiParameters, encodeFunctionData, getAddress, zeroAddress, type Hex } from 'viem'
import { encodeV4Swap } from '../v4/router'
import { v3SwapStep } from '../v3/encode'
import { v2SwapStep } from '../v2/encode'
import { MSG_SENDER, toRouterPlan, unwrapWeth, wrapEth } from './commands'
import { universalRouterAbi } from '../v4/abi'
import { decodeRouterCalldata, decodeRouterCommands } from './decode-commands'

const USDC = getAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
const WETH = getAddress('0x4200000000000000000000000000000000000006')
const USER = getAddress('0x00000000000000000000000000000000000000aa')
const key = { currency0: zeroAddress, currency1: USDC, fee: 500, tickSpacing: 10, hooks: zeroAddress } as const

const param = (params: { name: string; value: unknown }[] | undefined, name: string) => params?.find((p) => p.name === name)?.value

describe('decodeRouterCommands', () => {
  it('decodes a v4 exact-input plan into V4_SWAP actions and SWEEP', () => {
    const plan = encodeV4Swap({ poolKey: key, zeroForOne: true, mode: 'exactIn', amount: 10n ** 17n, limit: 290n, hookData: '0x1234', recipient: USER })
    const cmds = decodeRouterCommands(plan.commands, plan.inputs)
    expect(cmds.map((c) => c.name)).toEqual(['V4_SWAP', 'SWEEP'])
    expect(cmds[0].actions?.map((a) => a.name)).toEqual(['SWAP_EXACT_IN_SINGLE', 'SETTLE_ALL', 'TAKE_ALL'])
    const swap = param(cmds[0].actions?.[0].params, 'params') as { amountIn: bigint; hookData: Hex; poolKey: { currency1: string } }
    expect(swap.amountIn).toBe(10n ** 17n)
    expect(swap.hookData).toBe('0x1234')
    expect(swap.poolKey.currency1).toBe(USDC)
    expect(param(cmds[0].actions?.[2].params, 'minAmount')).toBe(290n)
    expect(param(cmds[1].params, 'recipient')).toBe(USER)
  })

  it('decodes a v4 exact-output plan', () => {
    const plan = encodeV4Swap({ poolKey: key, zeroForOne: false, mode: 'exactOut', amount: 5n, limit: 9n, hookData: '0x', recipient: USER })
    const [cmd] = decodeRouterCommands(plan.commands, plan.inputs)
    expect(cmd.actions?.[0].name).toBe('SWAP_EXACT_OUT_SINGLE')
    expect((param(cmd.actions?.[0].params, 'params') as { amountInMaximum: bigint }).amountInMaximum).toBe(9n)
  })

  it('decodes v3 with wrap/unwrap and v2 steps with the 5-field layout', () => {
    const v3 = v3SwapStep({ exactIn: true, tokenIn: WETH, tokenOut: USDC, fee: 500, recipient: MSG_SENDER, amount: 7n, limit: 3n, payerIsUser: false })
    const v2 = v2SwapStep({ exactIn: false, tokenIn: USDC, tokenOut: WETH, recipient: MSG_SENDER, amount: 4n, limit: 8n, payerIsUser: true })
    const plan = toRouterPlan([wrapEth(MSG_SENDER, 7n), v3, v2, unwrapWeth(MSG_SENDER, 0n)], 7n)
    const cmds = decodeRouterCommands(plan.commands, plan.inputs)
    expect(cmds.map((c) => c.name)).toEqual(['WRAP_ETH', 'V3_SWAP_EXACT_IN', 'V2_SWAP_EXACT_OUT', 'UNWRAP_WETH'])
    expect(param(cmds[1].params, 'path')).toBe(concatHex([WETH, '0x0001f4', USDC]).toLowerCase())
    expect(param(cmds[2].params, 'path')).toEqual([USDC, WETH])
    expect(param(cmds[2].params, 'amountInMax')).toBe(8n)
    expect(cmds.every((c) => !c.error)).toBe(true)
  })

  it('reads the allow-revert flag and names unknown commands', () => {
    const input = encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [USER, 1n])
    const cmds = decodeRouterCommands('0x8b3f', [input, '0x'])
    expect(cmds[0]).toMatchObject({ name: 'WRAP_ETH', allowRevert: true, command: 0x0b })
    expect(cmds[1].name).toBe('UNKNOWN_COMMAND_0x3f')
    expect(cmds[1].params).toBeUndefined()
  })

  it('reports a malformed input instead of throwing', () => {
    const [cmd] = decodeRouterCommands('0x0b', ['0x1234'])
    expect(cmd.error).toMatch(/Could not decode/)
  })
})

describe('decodeRouterCalldata', () => {
  it('decodes execute calldata with a deadline, and ignores other calldata', () => {
    const plan = toRouterPlan([wrapEth(MSG_SENDER, 1n)], 1n)
    const data = encodeFunctionData({ abi: universalRouterAbi, functionName: 'execute', args: [plan.commands, plan.inputs, 99n] })
    expect(decodeRouterCalldata(data)?.[0].name).toBe('WRAP_ETH')
    expect(decodeRouterCalldata('0xa9059cbb')).toBeUndefined()
  })
})
