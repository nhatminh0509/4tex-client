import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import type { Hex } from 'viem'
import { getV4Chain } from '../v4/chains'
import { poolIdOf, type PoolKey } from '../v4/pool-key'
import { quoteSingle, type Quote } from '../v4/quote'
import type { SwapMode } from '../v4/router'

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

type QuoteArgs = { poolKey: PoolKey; zeroForOne: boolean; mode: SwapMode; amount?: bigint; hookData: Hex }

/** Identifies the inputs a quote was computed for, so a quote is never applied to different inputs. */
export const quoteInputsKey = (a: QuoteArgs) =>
  [poolIdOf(a.poolKey), a.zeroForOne, a.mode, a.amount?.toString() ?? '', a.hookData.toLowerCase()].join('|')

export type TaggedQuote = Quote & { inputsKey: string }

export function useQuote(chainId: number, args: QuoteArgs) {
  const client = usePublicClient({ chainId })
  const key = quoteInputsKey(args)
  // Debounce the string key (stable identity), and only query once the inputs have settled, so the
  // query always runs with the arguments of the current render.
  const settled = useDebounced(key, 400) === key
  const query = useQuery({
    queryKey: ['quote', chainId, key],
    enabled: settled && !!client && !!args.amount && args.amount > 0n,
    retry: false,
    refetchInterval: 15_000,
    queryFn: async (): Promise<TaggedQuote> => ({
      ...(await quoteSingle(client!, getV4Chain(chainId), { ...args, amount: args.amount! })),
      inputsKey: key,
    }),
  })
  // Only expose a quote that belongs to the inputs currently on screen.
  const current = query.data?.inputsKey === key ? query.data : undefined
  return { ...query, data: current }
}
