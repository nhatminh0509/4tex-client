import { concatHex, encodeAbiParameters, toHex, zeroAddress, type Address, type Hex } from 'viem'
import type { PoolKey } from './pool-key'

// v4-periphery src/libraries/Actions.sol
export const ACTIONS = {
  SWAP_EXACT_IN_SINGLE: 0x06,
  SWAP_EXACT_OUT_SINGLE: 0x08,
  SETTLE_ALL: 0x0c,
  TAKE_ALL: 0x0f,
} as const

// universal-router contracts/libraries/Commands.sol
export const COMMANDS = {
  SWEEP: 0x04,
  V4_SWAP: 0x10,
} as const

const POOL_KEY_COMPONENTS = [
  { name: 'currency0', type: 'address' },
  { name: 'currency1', type: 'address' },
  { name: 'fee', type: 'uint24' },
  { name: 'tickSpacing', type: 'int24' },
  { name: 'hooks', type: 'address' },
] as const

// Single-swap params as deployed in the original Universal Router: the v4-periphery layout before
// `minHopPriceX36` was added in March 2026 (IV4Router.sol at commit 2827167).
const EXACT_IN_SINGLE = [{
  type: 'tuple',
  components: [
    { name: 'poolKey', type: 'tuple', components: POOL_KEY_COMPONENTS },
    { name: 'zeroForOne', type: 'bool' },
    { name: 'amountIn', type: 'uint128' },
    { name: 'amountOutMinimum', type: 'uint128' },
    { name: 'hookData', type: 'bytes' },
  ],
}] as const

const EXACT_OUT_SINGLE = [{
  type: 'tuple',
  components: [
    { name: 'poolKey', type: 'tuple', components: POOL_KEY_COMPONENTS },
    { name: 'zeroForOne', type: 'bool' },
    { name: 'amountOut', type: 'uint128' },
    { name: 'amountInMaximum', type: 'uint128' },
    { name: 'hookData', type: 'bytes' },
  ],
}] as const

const CURRENCY_AMOUNT = [{ type: 'address' }, { type: 'uint256' }] as const

export type SwapMode = 'exactIn' | 'exactOut'

export type SwapRequest = {
  poolKey: PoolKey
  zeroForOne: boolean
  mode: SwapMode
  /** exactIn: amount in; exactOut: amount out. */
  amount: bigint
  /** exactIn: minimum out; exactOut: maximum in. */
  limit: bigint
  hookData: Hex
  /** Recipient of swept native ETH (the connected wallet). */
  recipient: Address
}

export type EncodedSwap = { commands: Hex; inputs: Hex[]; value: bigint }

export function swapCurrencies(key: PoolKey, zeroForOne: boolean) {
  return zeroForOne
    ? { currencyIn: key.currency0, currencyOut: key.currency1 }
    : { currencyIn: key.currency1, currencyOut: key.currency0 }
}

/** Builds Universal Router `execute(commands, inputs, deadline)` arguments for a single-pool v4 swap. */
export function encodeV4Swap(req: SwapRequest): EncodedSwap {
  const { currencyIn, currencyOut } = swapCurrencies(req.poolKey, req.zeroForOne)
  const nativeIn = currencyIn === zeroAddress
  const exactIn = req.mode === 'exactIn'

  const swapParam = exactIn
    ? encodeAbiParameters(EXACT_IN_SINGLE, [{
      poolKey: req.poolKey, zeroForOne: req.zeroForOne, amountIn: req.amount, amountOutMinimum: req.limit, hookData: req.hookData,
    }])
    : encodeAbiParameters(EXACT_OUT_SINGLE, [{
      poolKey: req.poolKey, zeroForOne: req.zeroForOne, amountOut: req.amount, amountInMaximum: req.limit, hookData: req.hookData,
    }])

  const maxIn = exactIn ? req.amount : req.limit
  const minOut = exactIn ? req.limit : req.amount

  const actions = concatHex([
    toHex(exactIn ? ACTIONS.SWAP_EXACT_IN_SINGLE : ACTIONS.SWAP_EXACT_OUT_SINGLE, { size: 1 }),
    toHex(ACTIONS.SETTLE_ALL, { size: 1 }),
    toHex(ACTIONS.TAKE_ALL, { size: 1 }),
  ])
  const params = [
    swapParam,
    encodeAbiParameters(CURRENCY_AMOUNT, [currencyIn, maxIn]),
    encodeAbiParameters(CURRENCY_AMOUNT, [currencyOut, minOut]),
  ]
  const v4Input = encodeAbiParameters([{ type: 'bytes' }, { type: 'bytes[]' }], [actions, params])

  // SETTLE_ALL pays native input from the router's ETH balance (msg.value) and settles only the actual
  // debt. Exact output usually uses less than the maximum sent, and exact input can too (the swap stops
  // at the price limit, or a return-delta hook changes the amount), so always sweep the remainder back:
  // ETH left in the router can be swept by anyone.
  const sweep = nativeIn
  const commands = concatHex([
    toHex(COMMANDS.V4_SWAP, { size: 1 }),
    ...(sweep ? [toHex(COMMANDS.SWEEP, { size: 1 })] : []),
  ])
  const inputs = [
    v4Input,
    ...(sweep
      ? [encodeAbiParameters([{ type: 'address' }, { type: 'address' }, { type: 'uint256' }], [zeroAddress, req.recipient, 0n])]
      : []),
  ]
  return { commands, inputs, value: nativeIn ? maxIn : 0n }
}

/** Applies slippage in basis points: lowers the minimum out (exactIn) or raises the maximum in (exactOut). */
export function applySlippage(quoted: bigint, mode: SwapMode, slippageBps: number): bigint {
  const bps = BigInt(Math.round(slippageBps))
  return mode === 'exactIn' ? (quoted * (10_000n - bps)) / 10_000n : (quoted * (10_000n + bps) + 9_999n) / 10_000n
}
