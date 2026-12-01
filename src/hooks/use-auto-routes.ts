import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import type { Address, Hex } from 'viem'
import { getV4Chain } from '../v4/chains'
import type { SwapMode } from '../v4/router'
import type { PoolRef } from '../pools/pool-ref'
import { readPoolStateFor, type PoolStateView } from '../pools/swap'
import { quoteRoute } from '../pools/route'
import { findPaths, preselect, rankRoutes, resolvePaths, type QuotedRoute, type RankedRoute } from '../pools/auto-route'
import { useDebounced } from './use-quote'

export type AutoRoutePool = { ref: PoolRef; hookData: Hex }

type Args = {
  tokenIn?: Address
  tokenOut?: Address
  mode: SwapMode
  amount?: bigint
  /** exactOut: extra bought of each intermediate token (see `quoteRoute`). */
  padBps: number
}

export type AutoRoutes = {
  ranked: RankedRoute[]
  /** Routes found between the two tokens. */
  totalPaths: number
  /** Routes quoted (after dropping empty pools and keeping the best spot rates). */
  quotedCount: number
  /** The search stopped before listing every route. */
  truncated: boolean
}

const poolKey = (ref: PoolRef) => `${ref.version}:${ref.id.toLowerCase()}`

/** The state of every whitelisted pool, read together; a pool that cannot be read is left out. */
function useWhitelistStates(chainId: number, pools: readonly AutoRoutePool[]) {
  const client = usePublicClient({ chainId })
  const key = pools.map((p) => poolKey(p.ref)).sort().join(',')
  return useQuery({
    queryKey: ['whitelist-states', chainId, key],
    enabled: !!client && pools.length > 0,
    retry: false,
    staleTime: 30_000,
    queryFn: async () => {
      const v4 = getV4Chain(chainId)
      const read = await Promise.allSettled(pools.map((p) => readPoolStateFor(client!, v4, p.ref)))
      const states = new Map<string, PoolStateView>()
      read.forEach((r, i) => { if (r.status === 'fulfilled') states.set(poolKey(pools[i].ref), r.value) })
      return states
    },
  })
}

/**
 * Every route between two tokens through the whitelisted pools, quoted and ranked best first. Quotes share the hops
 * routes have in common. Quoted again when the inputs change, not on a timer: the chosen route is requoted by its swap card.
 */
export function useAutoRoutes(chainId: number, pools: readonly AutoRoutePool[], args: Args) {
  const client = usePublicClient({ chainId })
  const v4 = getV4Chain(chainId)
  const states = useWhitelistStates(chainId, pools)

  const found = useMemo(() => {
    if (!args.tokenIn || !args.tokenOut) return undefined
    const { paths, truncated } = findPaths(pools.map((p) => p.ref), v4, args.tokenIn, args.tokenOut)
    return { routes: resolvePaths(paths, v4), truncated }
  }, [pools, v4, args.tokenIn, args.tokenOut])

  const candidates = useMemo(() => {
    if (!found || !states.data) return undefined
    return preselect(found.routes, (ref) => states.data!.get(poolKey(ref)))
  }, [found, states.data])

  const hookDataOf = useMemo(() => new Map(pools.map((p) => [poolKey(p.ref), p.hookData])), [pools])
  const inputsKey = [
    chainId,
    candidates?.map((c) => c.hops.map((h) => `${poolKey(h.ref)}:${h.zeroForOne}:${hookDataOf.get(poolKey(h.ref)) ?? '0x'}`).join('>')).join('|') ?? '',
    args.mode, args.amount?.toString() ?? '', args.padBps,
  ].join('#')
  const settled = useDebounced(inputsKey, 400) === inputsKey

  const quotes = useQuery({
    queryKey: ['auto-routes', inputsKey],
    enabled: settled && !!client && !!candidates && candidates.length > 0 && !!args.amount && args.amount > 0n,
    retry: false,
    staleTime: Infinity,
    queryFn: async () => {
      const cache = new Map<string, Promise<bigint>>()
      const quoted = await Promise.all(candidates!.map(async (c): Promise<QuotedRoute> => {
        const hookData = c.hops.map((h) => hookDataOf.get(poolKey(h.ref)) ?? '0x')
        try {
          return { ...c, amounts: await quoteRoute(client!, v4, c.hops, { mode: args.mode, amount: args.amount!, hookData, padBps: args.padBps, cache }) }
        } catch (error) {
          return { ...c, error }
        }
      }))
      return { ranked: rankRoutes(quoted, args.mode), inputsKey }
    },
  })

  const data: AutoRoutes | undefined = found && candidates && quotes.data?.inputsKey === inputsKey
    ? { ranked: quotes.data.ranked, totalPaths: found.routes.length, quotedCount: candidates.length, truncated: found.truncated }
    : undefined
  return {
    data,
    /** The routes found, before quotes arrive (or when no amount is typed). */
    found: found?.routes,
    candidates,
    truncated: found?.truncated ?? false,
    isLoading: states.isLoading || (quotes.isFetching && !data),
    statesError: states.error,
    refetch: () => { states.refetch(); quotes.refetch() },
  }
}
