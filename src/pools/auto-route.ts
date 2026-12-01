import { zeroAddress, type Address } from 'viem'
import type { V4Chain } from '../v4/chains'
import type { SwapMode } from '../v4/router'
import { poolFeePips, type PoolRef } from './pool-ref'
import { bridgeable, resolveRoute, type RouteHop } from './route'
import type { PoolStateView } from './swap'

// Finds every route between two tokens through a set of pools, and ranks quoted routes. The routes found here are
// what `resolveRoute` accepts, so they swap through `buildRoutePlan` like a route the user typed pool by pool.

/** A route through `pools` in order, starting from `start` (a token of the first pool). */
export type FoundPath = { pools: PoolRef[]; start: Address }

/** Longest route searched. */
export const MAX_HOPS = 4
/** Most routes listed; a whitelist dense enough to pass it stops the search there. */
export const MAX_ENUMERATED_PATHS = 2000
/** Most search steps, so a dense whitelist cannot freeze the page. */
const MAX_SEARCH_STEPS = 200_000

const same = (a: Address, b: Address) => a.toLowerCase() === b.toLowerCase()

/** The token itself, and its native/wrapped twin when the router can wrap one into the other. */
export function withTwin(v4: V4Chain, token: Address): Address[] {
  if (v4.nativeWrap === false) return [token]
  if (same(token, zeroAddress)) return [token, v4.wrappedNative]
  if (same(token, v4.wrappedNative)) return [token, zeroAddress]
  return [token]
}

/** One key for a token and its twin, so a route never comes back to a token it already went through. */
const tokenKey = (v4: V4Chain, token: Address) =>
  v4.nativeWrap !== false && (same(token, zeroAddress) || same(token, v4.wrappedNative)) ? 'native' : token.toLowerCase()

/**
 * Every route of 1 to `maxHops` pools from `tokenIn` to `tokenOut`, fewest hops first. A route uses each pool once and
 * goes through each token once; native currency and its wrapped token count as one token at both ends and between hops
 * (the router wraps or unwraps between hops, as `resolveRoute` does). `truncated` is true when the search stopped early.
 */
export function findPaths(
  pools: readonly PoolRef[],
  v4: V4Chain,
  tokenIn: Address,
  tokenOut: Address,
  opts: { maxHops?: number; maxPaths?: number } = {},
): { paths: FoundPath[]; truncated: boolean } {
  const maxHops = opts.maxHops ?? MAX_HOPS
  const maxPaths = opts.maxPaths ?? MAX_ENUMERATED_PATHS
  const usable = pools.filter((p) => p.chainId === v4.chain.id)
  const targetKey = tokenKey(v4, tokenOut)
  const paths: FoundPath[] = []
  let steps = 0
  let truncated = false
  if (tokenKey(v4, tokenIn) === targetKey) return { paths, truncated }

  // Depth by depth, so the routes come out fewest hops first and a cut keeps the short ones.
  for (let depth = 1; depth <= maxHops && !truncated; depth++) {
    for (const start of withTwin(v4, tokenIn)) {
      const used = new Set<PoolRef>()
      const seen = new Set([tokenKey(v4, start)])
      const route: PoolRef[] = []
      const walk = (current: Address) => {
        if (truncated) return
        for (const pool of usable) {
          if (used.has(pool)) continue
          if (++steps > MAX_SEARCH_STEPS || paths.length >= maxPaths) {
            truncated = true
            return
          }
          const pair = [pool.token0.address, pool.token1.address]
          const exact = pair.findIndex((t) => same(t, current))
          const index = exact >= 0 ? exact : route.length > 0 ? pair.findIndex((t) => bridgeable(v4, current, t)) : -1
          if (index < 0) continue
          const next = pair[1 - index]
          const key = tokenKey(v4, next)
          if (key === targetKey) {
            if (route.length + 1 === depth) paths.push({ pools: [...route, pool], start })
            continue
          }
          if (seen.has(key) || route.length + 1 >= depth) continue
          used.add(pool)
          seen.add(key)
          route.push(pool)
          walk(next)
          route.pop()
          seen.delete(key)
          used.delete(pool)
          if (truncated) return
        }
      }
      walk(start)
    }
  }
  return { paths, truncated }
}

/** A found route resolved into hops. */
export type CandidateRoute = { path: FoundPath; hops: RouteHop[] }

/** Resolves found routes into hops; a route `resolveRoute` rejects (none should) is dropped. */
export function resolvePaths(paths: readonly FoundPath[], v4: V4Chain): CandidateRoute[] {
  const out: CandidateRoute[] = []
  for (const path of paths) {
    try {
      out.push({ path, hops: resolveRoute(path.pools, v4, path.start) })
    } catch {
      // Not a route the router can swap; skip it.
    }
  }
  return out
}

const Q96 = 2 ** 96

/**
 * Spot rate of one hop, in raw units of the token out per raw unit of the token in, after the LP fee. Float precision:
 * only used to choose which routes are worth quoting. A dynamic-fee v4 pool counts as no fee. 0 when the pool cannot
 * be swapped (uninitialized, empty).
 */
export function spotOutPerIn(ref: PoolRef, state: PoolStateView, zeroForOne: boolean): number {
  const fee = 1 - (poolFeePips(ref) ?? 0) / 1e6
  if (state.version === 'v2') {
    const [rIn, rOut] = zeroForOne ? [state.reserve0, state.reserve1] : [state.reserve1, state.reserve0]
    if (rIn === 0n || rOut === 0n) return 0
    return (Number(rOut) / Number(rIn)) * fee
  }
  if (state.sqrtPriceX96 === 0n) return 0
  const sqrt = Number(state.sqrtPriceX96) / Q96
  const price = sqrt * sqrt // token1 per token0
  return (zeroForOne ? price : 1 / price) * fee
}

/** Most routes quoted at once. */
export const MAX_QUOTED_ROUTES = 50

/**
 * The routes worth quoting: routes through a pool that cannot be swapped are dropped; when more than `max` remain, the
 * `max` with the best spot rate are kept. A route whose rate is unknown (a pool state not read) sorts after the others.
 */
export function preselect(
  routes: readonly CandidateRoute[],
  stateOf: (ref: PoolRef) => PoolStateView | undefined,
  max = MAX_QUOTED_ROUTES,
): CandidateRoute[] {
  const rated = routes.map((route, order) => {
    let rate: number | undefined = 1
    for (const hop of route.hops) {
      const state = stateOf(hop.ref)
      if (!state) {
        rate = undefined
        continue
      }
      const r = spotOutPerIn(hop.ref, state, hop.zeroForOne)
      if (r === 0) return { route, order, rate: 0 }
      if (rate !== undefined) rate *= r
    }
    return { route, order, rate }
  }).filter((r) => r.rate !== 0)
  if (rated.length <= max) return rated.map((r) => r.route)
  return rated
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || a.order - b.order)
    .slice(0, max)
    .sort((a, b) => a.order - b.order)
    .map((r) => r.route)
}

/** A quoted route: the amounts along it (see `quoteRoute`), or why its quote failed. */
export type QuotedRoute = CandidateRoute & ({ amounts: bigint[]; error?: undefined } | { amounts?: undefined; error: unknown })

/** A ranked route. `diffBps` is how much worse than the best route it is (0 for the best; undefined when it failed). */
export type RankedRoute = QuotedRoute & { diffBps?: number }

/**
 * Best route first: most out for exactIn, least in for exactOut, fewer hops on a tie. Failed quotes come last, in the
 * order they were found.
 */
export function rankRoutes(quoted: readonly QuotedRoute[], mode: SwapMode): RankedRoute[] {
  const value = (r: QuotedRoute) => (mode === 'exactIn' ? r.amounts![r.amounts!.length - 1] : r.amounts![0])
  const ok = quoted.filter((r) => r.amounts)
  const failed = quoted.filter((r) => !r.amounts)
  ok.sort((a, b) => {
    const va = value(a)
    const vb = value(b)
    if (va !== vb) return (mode === 'exactIn' ? vb > va : va > vb) ? 1 : -1
    return a.hops.length - b.hops.length
  })
  const best = ok[0] ? value(ok[0]) : undefined
  const diff = (v: bigint) => {
    if (!best) return 0
    const bps = mode === 'exactIn' ? ((best - v) * 1_000_000n) / best : ((v - best) * 1_000_000n) / best
    return Number(bps) / 100
  }
  return [...ok.map((r) => ({ ...r, diffBps: diff(value(r)) })), ...failed.map((r) => ({ ...r }))]
}

/** A stable id for a route: its pools, in order, with the direction through each. */
export const routeId = (hops: readonly RouteHop[]) => hops.map((h) => `${h.ref.id.toLowerCase()}:${h.zeroForOne ? 1 : 0}`).join('>')
