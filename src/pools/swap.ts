import { parseEventLogs, zeroAddress, type Address, type Hex, type PublicClient, type TransactionReceipt } from 'viem'
import type { V4Chain } from '../v4/chains'
import { quoteSingle, type Quote } from '../v4/quote'
import { encodeV4Swap, type SwapMode } from '../v4/router'
import { readPoolState as readV4State, type PoolState as V4State } from '../v4/state-view'
import { swapEventsFor as v4SwapEvents } from '../v4/result'
import { ADDRESS_THIS, MSG_SENDER, toRouterPlan, unwrapWeth, wrapEth, type RouterPlan, type RouterStep } from '../router/commands'
import { readV2State, v2PairAbi, type V2State } from '../v2/pair'
import { v2AmountIn, v2AmountOut } from '../v2/quote'
import { v2SwapStep } from '../v2/encode'
import { readV3State, v3PoolAbi, type V3State } from '../v3/pool'
import { quoteV3 } from '../v3/quote'
import { v3SwapStep } from '../v3/encode'
import type { PoolRef } from './pool-ref'

// Per-version dispatch for the swap card: state, quote, router plan and Swap events.

export type PoolStateView =
  | ({ version: 'v4' } & V4State)
  | ({ version: 'v3' } & V3State)
  | ({ version: 'v2' } & V2State)

export async function readPoolStateFor(client: PublicClient, v4: V4Chain, ref: PoolRef): Promise<PoolStateView> {
  if (ref.version === 'v4') return { version: 'v4', ...(await readV4State(client, v4, ref.id)) }
  if (ref.version === 'v3') return { version: 'v3', ...(await readV3State(client, ref.id)) }
  return { version: 'v2', ...(await readV2State(client, ref.id)) }
}

/** False when the pool cannot be swapped at all (uninitialized v3/v4, empty v2 pair). */
export function isSwappable(state: PoolStateView): boolean {
  return state.version === 'v2' ? state.reserve0 > 0n && state.reserve1 > 0n : state.sqrtPriceX96 > 0n
}

/** The pool's own tokens in swap order. */
export function swapTokens(ref: PoolRef, zeroForOne: boolean): { tokenIn: Address; tokenOut: Address } {
  const [a, b] = ref.version === 'v4' ? [ref.key.currency0, ref.key.currency1] : [ref.token0.address, ref.token1.address]
  return zeroForOne ? { tokenIn: a, tokenOut: b } : { tokenIn: b, tokenOut: a }
}

export type SwapIntent = {
  zeroForOne: boolean
  mode: SwapMode
  /** exactIn: amount in; exactOut: amount out. */
  amount: bigint
  /** exactIn: minimum out; exactOut: maximum in. */
  limit: bigint
  /** v4 only. */
  hookData: Hex
  /** The connected wallet, used where a step needs an explicit recipient. */
  recipient: Address
  /** v2/v3: the input side is the wrapped native token and the user pays native currency. */
  payNative: boolean
  /** v2/v3: the output side is the wrapped native token and the user receives native currency. */
  receiveNative: boolean
}

export async function quotePool(
  client: PublicClient,
  v4: V4Chain,
  ref: PoolRef,
  args: { zeroForOne: boolean; mode: SwapMode; amount: bigint; hookData: Hex },
): Promise<Quote> {
  const exactIn = args.mode === 'exactIn'
  if (ref.version === 'v4') return quoteSingle(client, v4, { ...args, poolKey: ref.key })
  const { tokenIn, tokenOut } = swapTokens(ref, args.zeroForOne)
  if (ref.version === 'v3') {
    if (!v4.v3QuoterV2) throw new Error(`No QuoterV2 configured for ${v4.chain.name}`)
    return quoteV3(client, v4.v3QuoterV2, { tokenIn, tokenOut, fee: ref.fee, exactIn, amount: args.amount })
  }
  const { reserve0, reserve1 } = await readV2State(client, ref.id)
  const [rIn, rOut] = args.zeroForOne ? [reserve0, reserve1] : [reserve1, reserve0]
  return { amount: exactIn ? v2AmountOut(args.amount, rIn, rOut) : v2AmountIn(args.amount, rIn, rOut) }
}

/**
 * Universal Router commands for one single-pool swap. For v2/v3 with native currency:
 * pay native = WRAP_ETH into the router, swap paid by the router, then UNWRAP_WETH of anything left over;
 * receive native = swap to the router, then UNWRAP_WETH to the user with the minimum output.
 */
export function buildSwapPlan(ref: PoolRef, intent: SwapIntent): RouterPlan {
  if (ref.version === 'v4') {
    return encodeV4Swap({
      poolKey: ref.key, zeroForOne: intent.zeroForOne, mode: intent.mode, amount: intent.amount,
      limit: intent.limit, hookData: intent.hookData, recipient: intent.recipient,
    })
  }
  if (intent.payNative && intent.receiveNative) throw new Error('A pool cannot have the wrapped native token on both sides')
  const exactIn = intent.mode === 'exactIn'
  const { tokenIn, tokenOut } = swapTokens(ref, intent.zeroForOne)
  const maxIn = exactIn ? intent.amount : intent.limit
  const minOut = exactIn ? intent.limit : intent.amount
  const swap = {
    exactIn, tokenIn, tokenOut,
    recipient: intent.receiveNative ? ADDRESS_THIS : MSG_SENDER,
    amount: intent.amount, limit: intent.limit,
    payerIsUser: !intent.payNative,
  }
  const steps: RouterStep[] = [
    ...(intent.payNative ? [wrapEth(ADDRESS_THIS, maxIn)] : []),
    ref.version === 'v3' ? v3SwapStep({ ...swap, fee: ref.fee }) : v2SwapStep(swap),
    ...(intent.receiveNative ? [unwrapWeth(MSG_SENDER, minOut)] : []),
    // Exact output, or an exact input that settles less than wrapped, leaves wrapped native in the router.
    ...(intent.payNative ? [unwrapWeth(MSG_SENDER, 0n)] : []),
  ]
  return toRouterPlan(steps, intent.payNative ? maxIn : 0n)
}

/** Swap event amounts from the swapper's side: negative = paid into the pool, positive = received. */
export type PoolSwapEvent = { amount0: bigint; amount1: bigint; tick?: number; liquidity?: bigint; fee?: number }

export function poolSwapEvents(ref: PoolRef, v4: V4Chain, receipt: TransactionReceipt): PoolSwapEvent[] {
  if (ref.version === 'v4') return v4SwapEvents(receipt, v4.poolManager, ref.id)
  const fromPool = (l: { address: Address }) => l.address.toLowerCase() === ref.id.toLowerCase()
  if (ref.version === 'v3') {
    // v3 amounts are from the pool's side (positive = into the pool), so flip them.
    return parseEventLogs({ abi: v3PoolAbi, eventName: 'Swap', logs: receipt.logs }).filter(fromPool)
      .map(({ args }) => ({ amount0: -args.amount0, amount1: -args.amount1, tick: args.tick, liquidity: args.liquidity, fee: ref.fee }))
  }
  return parseEventLogs({ abi: v2PairAbi, eventName: 'Swap', logs: receipt.logs }).filter(fromPool)
    .map(({ args }) => ({ amount0: args.amount0Out - args.amount0In, amount1: args.amount1Out - args.amount1In }))
}

/** True when `token` is this chain's wrapped native token and the router can wrap/unwrap it. */
export function canUseNative(v4: V4Chain, ref: PoolRef, token: Address): boolean {
  return ref.version !== 'v4' && v4.nativeWrap !== false && token.toLowerCase() === v4.wrappedNative.toLowerCase()
}

export const NATIVE = zeroAddress
