import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import type { Hex } from 'viem'
import { getV4Chain } from '../v4/chains'
import type { SwapMode } from '../v4/router'
import { quoteRoute, type RouteHop } from '../pools/route'
import { useDebounced } from './use-quote'

type RouteQuoteArgs = { mode: SwapMode; amount?: bigint; hookData: readonly Hex[]; padBps: number }

/** Identifies the inputs a route quote was computed for, so a quote is never applied to different inputs. */
const routeInputsKey = (hops: readonly RouteHop[], a: RouteQuoteArgs) => [
  hops.map((h) => `${h.ref.version}:${h.ref.id.toLowerCase()}:${h.zeroForOne}`).join('>'),
  a.mode, a.amount?.toString() ?? '', a.hookData.join(',').toLowerCase(), a.padBps,
].join('|')

/** The token amounts along a route (see `quoteRoute`), requoted every 15 s, for the inputs on screen only. */
export function useRouteQuote(chainId: number, hops: readonly RouteHop[] | undefined, args: RouteQuoteArgs) {
  const client = usePublicClient({ chainId })
  const key = hops ? routeInputsKey(hops, args) : ''
  const settled = useDebounced(key, 400) === key
  const query = useQuery({
    queryKey: ['route-quote', chainId, key],
    enabled: settled && !!client && !!hops && !!args.amount && args.amount > 0n,
    retry: false,
    refetchInterval: 15_000,
    queryFn: async () => ({
      amounts: await quoteRoute(client!, getV4Chain(chainId), hops!, { ...args, amount: args.amount! }),
      inputsKey: key,
    }),
  })
  const current = query.data?.inputsKey === key ? query.data : undefined
  return { ...query, data: current }
}
