import { decodeAbiParameters, decodeFunctionData, hexToNumber, parseAbiParameters, sliceHex, size, type AbiParameter, type Hex } from 'viem'
import { toParams, type DecodedParam } from '../explorer/params'
import { EXACT_IN_SINGLE, EXACT_OUT_SINGLE, POOL_KEY_COMPONENTS } from '../v4/router'
import { universalRouterAbi } from '../v4/abi'

// universal-router contracts/libraries/Commands.sol at the original router's version (commit 5aefc7e).
export const COMMAND_NAMES: Readonly<Record<number, string>> = {
  0x00: 'V3_SWAP_EXACT_IN', 0x01: 'V3_SWAP_EXACT_OUT', 0x02: 'PERMIT2_TRANSFER_FROM', 0x03: 'PERMIT2_PERMIT_BATCH',
  0x04: 'SWEEP', 0x05: 'TRANSFER', 0x06: 'PAY_PORTION', 0x08: 'V2_SWAP_EXACT_IN', 0x09: 'V2_SWAP_EXACT_OUT',
  0x0a: 'PERMIT2_PERMIT', 0x0b: 'WRAP_ETH', 0x0c: 'UNWRAP_WETH', 0x0d: 'PERMIT2_TRANSFER_FROM_BATCH',
  0x0e: 'BALANCE_CHECK_ERC20', 0x10: 'V4_SWAP', 0x11: 'V3_POSITION_MANAGER_PERMIT', 0x12: 'V3_POSITION_MANAGER_CALL',
  0x13: 'V4_INITIALIZE_POOL', 0x14: 'V4_POSITION_MANAGER_CALL', 0x21: 'EXECUTE_SUB_PLAN',
}

// v4-periphery src/libraries/Actions.sol.
export const ACTION_NAMES: Readonly<Record<number, string>> = {
  0x00: 'INCREASE_LIQUIDITY', 0x01: 'DECREASE_LIQUIDITY', 0x02: 'MINT_POSITION', 0x03: 'BURN_POSITION',
  0x04: 'INCREASE_LIQUIDITY_FROM_DELTAS', 0x05: 'MINT_POSITION_FROM_DELTAS', 0x06: 'SWAP_EXACT_IN_SINGLE',
  0x07: 'SWAP_EXACT_IN', 0x08: 'SWAP_EXACT_OUT_SINGLE', 0x09: 'SWAP_EXACT_OUT', 0x0a: 'DONATE', 0x0b: 'SETTLE',
  0x0c: 'SETTLE_ALL', 0x0d: 'SETTLE_PAIR', 0x0e: 'TAKE', 0x0f: 'TAKE_ALL', 0x10: 'TAKE_PORTION', 0x11: 'TAKE_PAIR',
  0x12: 'CLOSE_CURRENCY', 0x13: 'CLEAR_OR_TAKE', 0x14: 'SWEEP', 0x15: 'WRAP', 0x16: 'UNWRAP', 0x17: 'MINT_6909',
  0x18: 'BURN_6909',
}

const FLAG_ALLOW_REVERT = 0x80
const COMMAND_TYPE_MASK = 0x3f

const PERMIT_SINGLE = {
  name: 'permitSingle', type: 'tuple', components: [
    { name: 'details', type: 'tuple', components: [
      { name: 'token', type: 'address' }, { name: 'amount', type: 'uint160' },
      { name: 'expiration', type: 'uint48' }, { name: 'nonce', type: 'uint48' },
    ] },
    { name: 'spender', type: 'address' },
    { name: 'sigDeadline', type: 'uint256' },
  ],
} as const

// Command inputs, as Dispatcher.sol of the original router decodes them (V2/V3 swaps take 5 fields).
const COMMAND_LAYOUTS: Readonly<Record<number, readonly AbiParameter[]>> = {
  0x00: parseAbiParameters('address recipient, uint256 amountIn, uint256 amountOutMin, bytes path, bool payerIsUser'),
  0x01: parseAbiParameters('address recipient, uint256 amountOut, uint256 amountInMax, bytes path, bool payerIsUser'),
  0x02: parseAbiParameters('address token, address recipient, uint160 amount'),
  0x04: parseAbiParameters('address token, address recipient, uint256 amountMin'),
  0x05: parseAbiParameters('address token, address recipient, uint256 value'),
  0x06: parseAbiParameters('address token, address recipient, uint256 bips'),
  0x08: parseAbiParameters('address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser'),
  0x09: parseAbiParameters('address recipient, uint256 amountOut, uint256 amountInMax, address[] path, bool payerIsUser'),
  0x0a: [PERMIT_SINGLE, { name: 'signature', type: 'bytes' }],
  0x0b: parseAbiParameters('address recipient, uint256 amount'),
  0x0c: parseAbiParameters('address recipient, uint256 amountMin'),
  0x0e: parseAbiParameters('address owner, address token, uint256 minBalance'),
  0x10: parseAbiParameters('bytes actions, bytes[] params'),
  0x13: [{ name: 'poolKey', type: 'tuple', components: POOL_KEY_COMPONENTS }, { name: 'sqrtPriceX96', type: 'uint160' }],
  0x21: parseAbiParameters('bytes commands, bytes[] inputs'),
}

const PATH_KEY = {
  name: 'path', type: 'tuple[]', components: [
    { name: 'intermediateCurrency', type: 'address' }, { name: 'fee', type: 'uint24' },
    { name: 'tickSpacing', type: 'int24' }, { name: 'hooks', type: 'address' }, { name: 'hookData', type: 'bytes' },
  ],
} as const

// Router action params (v4-periphery V4Router/BaseActionsRouter at the original router's version).
const ACTION_LAYOUTS: Readonly<Record<number, readonly AbiParameter[]>> = {
  0x06: [{ ...EXACT_IN_SINGLE[0], name: 'params' }],
  0x07: [{ name: 'params', type: 'tuple', components: [
    { name: 'currencyIn', type: 'address' }, PATH_KEY, { name: 'amountIn', type: 'uint128' }, { name: 'amountOutMinimum', type: 'uint128' },
  ] }],
  0x08: [{ ...EXACT_OUT_SINGLE[0], name: 'params' }],
  0x09: [{ name: 'params', type: 'tuple', components: [
    { name: 'currencyOut', type: 'address' }, PATH_KEY, { name: 'amountOut', type: 'uint128' }, { name: 'amountInMaximum', type: 'uint128' },
  ] }],
  0x0b: parseAbiParameters('address currency, uint256 amount, bool payerIsUser'),
  0x0c: parseAbiParameters('address currency, uint256 maxAmount'),
  0x0d: parseAbiParameters('address currency0, address currency1'),
  0x0e: parseAbiParameters('address currency, address recipient, uint256 amount'),
  0x0f: parseAbiParameters('address currency, uint256 minAmount'),
  0x10: parseAbiParameters('address currency, address recipient, uint256 bips'),
  0x11: parseAbiParameters('address currency0, address currency1, address recipient'),
  0x12: parseAbiParameters('address currency'),
  0x13: parseAbiParameters('address currency, uint256 amountMax'),
  0x14: parseAbiParameters('address currency, address to'),
  0x15: parseAbiParameters('uint256 amount'),
  0x16: parseAbiParameters('uint256 amount'),
}

export type V4Action = { action: number; name: string; params?: DecodedParam[]; raw: Hex; error?: string }

export type RouterCommand = {
  index: number
  command: number
  name: string
  allowRevert: boolean
  raw: Hex
  params?: DecodedParam[]
  /** V4_SWAP: its actions in order. */
  actions?: V4Action[]
  /** EXECUTE_SUB_PLAN: its commands. */
  subPlan?: RouterCommand[]
  error?: string
}

const hexName = (n: number) => `0x${n.toString(16).padStart(2, '0')}`

function decodeParams(layout: readonly AbiParameter[] | undefined, raw: Hex): { params?: DecodedParam[]; values?: readonly unknown[]; error?: string } {
  if (!layout) return {}
  try {
    const values = decodeAbiParameters(layout, raw)
    return { params: toParams(layout, values), values }
  } catch (e) {
    return { error: `Could not decode input: ${(e as Error).message.split('\n')[0]}` }
  }
}

/** Splits V4_SWAP's `actions` bytes and decodes each action's params. */
export function decodeV4Actions(actions: Hex, params: readonly Hex[]): V4Action[] {
  return Array.from({ length: size(actions) }, (_, i) => {
    const action = hexToNumber(sliceHex(actions, i, i + 1))
    const raw = params[i] ?? '0x'
    const name = ACTION_NAMES[action] ?? `UNKNOWN_ACTION_${hexName(action)}`
    const { params: decoded, error } = decodeParams(ACTION_LAYOUTS[action], raw)
    return { action, name, raw, params: decoded, error: params[i] === undefined ? 'Missing params' : error }
  })
}

/** Splits a Universal Router `commands` string and decodes each input, including V4_SWAP actions and sub-plans. */
export function decodeRouterCommands(commands: Hex, inputs: readonly Hex[], depth = 0): RouterCommand[] {
  return Array.from({ length: size(commands) }, (_, index) => {
    const byte = hexToNumber(sliceHex(commands, index, index + 1))
    const command = byte & COMMAND_TYPE_MASK
    const raw = inputs[index] ?? '0x'
    const name = COMMAND_NAMES[command] ?? `UNKNOWN_COMMAND_${hexName(command)}`
    const out: RouterCommand = { index, command, name, allowRevert: (byte & FLAG_ALLOW_REVERT) !== 0, raw }
    if (inputs[index] === undefined) return { ...out, error: 'Missing input' }
    const { params, values, error } = decodeParams(COMMAND_LAYOUTS[command], raw)
    Object.assign(out, { params, error })
    if (values && command === 0x10) out.actions = decodeV4Actions(values[0] as Hex, values[1] as readonly Hex[])
    if (values && command === 0x21 && depth < 4) out.subPlan = decodeRouterCommands(values[0] as Hex, values[1] as readonly Hex[], depth + 1)
    return out
  })
}

/** Decodes Universal Router calldata (`execute` with or without deadline); undefined for other calldata. */
export function decodeRouterCalldata(data: Hex): RouterCommand[] | undefined {
  try {
    const { args } = decodeFunctionData({ abi: ROUTER_ABI, data })
    return decodeRouterCommands(args[0] as Hex, args[1] as readonly Hex[])
  } catch {
    return undefined
  }
}

const ROUTER_ABI = [...universalRouterAbi, {
  type: 'function', name: 'execute', stateMutability: 'payable', outputs: [],
  inputs: [{ name: 'commands', type: 'bytes' }, { name: 'inputs', type: 'bytes[]' }],
}] as const
