import { zeroAddress, type Address, type Hex, type PublicClient } from 'viem'
import type { V4Chain } from '../v4/chains'
import type { TokenInfo } from '../v4/tokens'
import { CONTRACT_BALANCE, applySlippage, v4HopStep, type SwapMode } from '../v4/router'
import { ADDRESS_THIS, MSG_SENDER, sweepToken, toRouterPlan, unwrapWeth, wrapEth, type RouterPlan, type RouterStep } from '../router/commands'
import { v2SwapStep } from '../v2/encode'
import { v3SwapStep } from '../v3/encode'
import { quotePool } from './swap'
import type { PoolRef } from './pool-ref'

// A multi-pool route: the user names each pool in order, and one Universal Router call swaps through all of
// them. Hops pass tokens to each other through the router's own balance, so v2, v3 and v4 pools mix freely.

/** Native ETH (a v4 currency of address zero). */
const ETH = zeroAddress

export type RouteHop = {
  ref: PoolRef
  zeroForOne: boolean
  tokenIn: TokenInfo
  tokenOut: TokenInfo
  /** How the router turns the previous hop's output into this hop's input when one is ETH and the other WETH. */
  bridge?: 'wrap' | 'unwrap'
}

/** A route problem, tied to the hop (0-based) that causes it. */
export class RouteError extends Error {
  constructor(readonly hop: number, message: string) {
    super(message)
  }
}

const same = (a: Address, b: Address) => a.toLowerCase() === b.toLowerCase()

/** True when the router can turn one token into the other by wrapping or unwrapping. */
export const bridgeable = (v4: V4Chain, a: Address, b: Address) =>
  v4.nativeWrap !== false && ((same(a, ETH) && same(b, v4.wrappedNative)) || (same(a, v4.wrappedNative) && same(b, ETH)))

/**
 * Orders the pools into hops starting from `startToken`, one of the first pool's tokens. Each next pool must
 * trade the previous hop's output, or its wrapped/native twin (the router wraps or unwraps in between).
 */
export function resolveRoute(refs: readonly PoolRef[], v4: V4Chain, startToken: Address): RouteHop[] {
  if (refs.length === 0) throw new RouteError(0, 'Add at least one pool.')
  const hops: RouteHop[] = []
  let current = startToken
  refs.forEach((ref, i) => {
    if (ref.chainId !== v4.chain.id) throw new RouteError(i, `Pool ${i + 1} is on another network.`)
    const pair = [ref.token0, ref.token1]
    const exact = pair.findIndex((t) => same(t.address, current))
    const index = exact >= 0 ? exact : i > 0 ? pair.findIndex((t) => bridgeable(v4, current, t.address)) : -1
    if (index < 0) {
      const symbol = i > 0 ? hops[i - 1].tokenOut.symbol : current
      throw new RouteError(i, i === 0 ? 'Pick one of the first pool\'s tokens to start from.' : `Pool ${i + 1} does not trade ${symbol}.`)
    }
    const tokenIn = pair[index]
    const tokenOut = pair[1 - index]
    hops.push({
      ref, zeroForOne: index === 0, tokenIn, tokenOut,
      ...(exact < 0 ? { bridge: same(current, ETH) ? 'wrap' as const : 'unwrap' as const } : {}),
    })
    current = tokenOut.address
  })
  return hops
}

/** A quote that failed at one hop. */
export class RouteQuoteError extends Error {
  constructor(readonly hop: number, readonly cause: unknown) {
    super(`Pool ${hop + 1}: ${cause instanceof Error ? cause.message : String(cause)}`)
  }
}

export type RouteQuoteArgs = {
  mode: SwapMode
  /** exactIn: amount in; exactOut: amount out. */
  amount: bigint
  /** hookData per hop (ignored for v2/v3). */
  hookData: readonly Hex[]
  /** exactOut: how much extra of each intermediate token to buy, so the next hop's input can move a little. */
  padBps: number
  /**
   * Shares hop quotes between routes quoted with the same inputs: two routes with the same first hops (exactIn) or
   * last hops (exactOut) quote those hops once. Keyed by pool, direction, mode, amount and hookData.
   */
  cache?: Map<string, Promise<bigint>>
}

/**
 * The token amounts along the route, `amounts[i]` into hop i and `amounts[n]` out of the last hop.
 * exactIn quotes forward. exactOut quotes backward from the last hop; every intermediate amount is raised by
 * `padBps` before the hop that produces it is quoted, and those padded amounts are what the hops buy.
 */
export async function quoteRoute(client: PublicClient, v4: V4Chain, hops: readonly RouteHop[], args: RouteQuoteArgs): Promise<bigint[]> {
  const n = hops.length
  const quote = async (i: number, mode: SwapMode, amount: bigint) => {
    try {
      const h = hops[i]
      const hookData = args.hookData[i] ?? '0x'
      const run = async () => (await quotePool(client, v4, h.ref, { zeroForOne: h.zeroForOne, mode, amount, hookData })).amount
      if (!args.cache) return await run()
      const key = `${h.ref.version}:${h.ref.id.toLowerCase()}:${h.zeroForOne}:${mode}:${amount}:${hookData.toLowerCase()}`
      let hit = args.cache.get(key)
      if (!hit) args.cache.set(key, (hit = run()))
      return await hit
    } catch (e) {
      throw new RouteQuoteError(i, e)
    }
  }
  const amounts = new Array<bigint>(n + 1)
  if (args.mode === 'exactIn') {
    amounts[0] = args.amount
    for (let i = 0; i < n; i++) amounts[i + 1] = await quote(i, 'exactIn', amounts[i])
  } else {
    amounts[n] = args.amount
    for (let i = n - 1; i >= 0; i--) {
      const needed = await quote(i, 'exactOut', amounts[i + 1])
      amounts[i] = i > 0 ? applySlippage(needed, 'exactOut', args.padBps) : needed
    }
  }
  return amounts
}

export type RouteIntent = {
  mode: SwapMode
  /** From `quoteRoute`; exactOut uses the intermediate amounts as what each hop buys. */
  amounts: readonly bigint[]
  /** exactIn: minimum out of the last hop; exactOut: maximum in of the first hop. */
  limit: bigint
  hookData: readonly Hex[]
  /** The first token is WETH and the user pays native currency (the router wraps it). */
  payNative: boolean
  /** The last token is WETH and the user receives native currency (the router unwraps it). */
  receiveNative: boolean
}

/** True when the user pays native currency: a v4 hop starting from ETH, or WETH paid as ETH. */
export const paysNative = (hops: readonly RouteHop[], intent: Pick<RouteIntent, 'payNative'>) =>
  intent.payNative || same(hops[0].tokenIn.address, ETH)

function hopStep(hop: RouteHop, a: {
  exactIn: boolean; amount: bigint; limit: bigint; hookData: Hex; payerIsUser: boolean; recipient: Address
}): RouterStep {
  const { ref } = hop
  if (ref.version === 'v4') {
    return v4HopStep({
      poolKey: ref.key, zeroForOne: hop.zeroForOne, mode: a.exactIn ? 'exactIn' : 'exactOut',
      amount: a.amount, limit: a.limit, hookData: a.hookData, payerIsUser: a.payerIsUser, recipient: a.recipient,
    })
  }
  const swap = {
    exactIn: a.exactIn, tokenIn: hop.tokenIn.address, tokenOut: hop.tokenOut.address,
    recipient: a.recipient, amount: a.amount, limit: a.limit, payerIsUser: a.payerIsUser,
  }
  return ref.version === 'v3' ? v3SwapStep({ ...swap, fee: ref.fee }) : v2SwapStep(swap)
}

/**
 * Universal Router commands for the whole route. Every hop but the last sends its output to the router.
 * exactIn: the first hop spends the amount in, every later hop spends all the router holds (CONTRACT_BALANCE),
 * and only the last hop checks the minimum out. exactOut: each hop buys exactly its quoted (padded) amount
 * and may spend up to what the previous hop bought; the leftovers are swept back to the user at the end.
 */
export function buildRoutePlan(hops: readonly RouteHop[], v4: V4Chain, intent: RouteIntent): RouterPlan {
  const n = hops.length
  if (n === 0) throw new RouteError(0, 'Add at least one pool.')
  if (intent.amounts.length !== n + 1) throw new Error('Route amounts do not match the hops')
  const first = hops[0]
  const last = hops[n - 1]
  if (intent.payNative && !(v4.nativeWrap !== false && same(first.tokenIn.address, v4.wrappedNative))) {
    throw new RouteError(0, 'Paying native currency needs a route that starts from the wrapped native token.')
  }
  if (intent.receiveNative && !(v4.nativeWrap !== false && same(last.tokenOut.address, v4.wrappedNative))) {
    throw new RouteError(n - 1, 'Receiving native currency needs a route that ends in the wrapped native token.')
  }
  const exactIn = intent.mode === 'exactIn'
  const nativeIn = paysNative(hops, intent)
  const amountIn = intent.amounts[0]
  const amountOut = intent.amounts[n]
  const maxIn = exactIn ? amountIn : intent.limit
  const minOut = exactIn ? intent.limit : amountOut

  const steps: RouterStep[] = []
  if (intent.payNative) steps.push(wrapEth(ADDRESS_THIS, maxIn))
  hops.forEach((hop, i) => {
    if (hop.bridge === 'wrap') steps.push(wrapEth(ADDRESS_THIS, CONTRACT_BALANCE))
    if (hop.bridge === 'unwrap') steps.push(unwrapWeth(ADDRESS_THIS, 0n))
    const isFirst = i === 0
    const isLast = i === n - 1
    steps.push(hopStep(hop, {
      exactIn,
      amount: exactIn ? (isFirst ? amountIn : CONTRACT_BALANCE) : intent.amounts[i + 1],
      limit: exactIn ? (isLast ? intent.limit : 0n) : (isFirst ? intent.limit : intent.amounts[i]),
      hookData: intent.hookData[i] ?? '0x',
      payerIsUser: isFirst && !nativeIn,
      recipient: isLast && !intent.receiveNative ? MSG_SENDER : ADDRESS_THIS,
    }))
  })
  if (intent.receiveNative) steps.push(unwrapWeth(MSG_SENDER, minOut))

  // Return what the router may still hold: the native input not spent (both modes), and in exactOut every
  // token a hop paid from the router's balance. Unspent native input goes back as native currency.
  const held = new Map<string, Address>()
  if (nativeIn) held.set(first.tokenIn.address.toLowerCase(), first.tokenIn.address)
  if (!exactIn) hops.slice(1).forEach((h) => held.set(h.tokenIn.address.toLowerCase(), h.tokenIn.address))
  for (const token of held.values()) {
    if (intent.payNative && same(token, first.tokenIn.address)) steps.push(unwrapWeth(MSG_SENDER, 0n))
    else steps.push(sweepToken(token, MSG_SENDER))
  }
  return toRouterPlan(steps, nativeIn ? maxIn : 0n)
}
