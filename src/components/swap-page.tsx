import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { getV4Chain } from '../v4/chains'
import type { PoolRef } from '../pools/pool-ref'
import { isSwappable } from '../pools/swap'
import { MAX_HOPS, RouteError, resolveRoute, type RouteHop } from '../pools/route'
import { navigate } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { loadPoolById, PoolPicker } from './pool-picker'
import { PoolDetails, PoolStrip, usePoolStates } from './pool-state'
import { RouteForm } from './route-form'
import { SwapForm } from './swap-form'
import { SwapHistory } from './swap-history'
import { errorMessage } from './swap-settings'
import { Icon } from './ui'

const sameIds = (pools: readonly PoolRef[], ids: readonly string[] | undefined) =>
  pools.length === (ids?.length ?? 0) && pools.every((p, i) => p.id.toLowerCase() === ids![i].toLowerCase())

/**
 * The swap tool: one exact pool, or a chain of up to MAX_HOPS pools swapped through in one transaction. With one
 * pool it is the one-pool card; adding a pool turns it into a route. The pools are kept in the URL.
 */
export function SwapPage({ chainId, initialPools, onConnect }: { chainId: number; initialPools?: readonly string[]; onConnect: () => void }) {
  const tr = useT()
  const v4 = getV4Chain(chainId)
  const client = usePublicClient({ chainId })
  const [pools, setPools] = useState<PoolRef[]>([])
  const [hookData, setHookData] = useState<string[]>([])
  // Which token of the first pool a route starts from; only asked when both would chain.
  const [start, setStart] = useState<0 | 1>(0)
  // The pool being replaced (its index), or `pools.length` when one is being added.
  const [picking, setPicking] = useState<number>()
  const [historyVersion, setHistoryVersion] = useState(0)

  // Pools named in the URL (on load, or a link followed later) are looked up; the URL the page writes itself
  // already matches the pools on screen, so it is not looked up again.
  const linked = initialPools && !sameIds(pools, initialPools) ? initialPools : undefined
  const initial = useQuery({
    queryKey: ['swap-pools', chainId, linked?.join(',') ?? ''],
    enabled: !!client && !!linked,
    retry: false,
    staleTime: Infinity,
    queryFn: () => Promise.all(linked!.map((id) => loadPoolById(client!, chainId, id))),
  })
  useEffect(() => {
    if (!initial.data || !linked || sameIds(pools, linked) || !sameIds(initial.data, linked)) return
    setPools(initial.data)
    setHookData(initial.data.map(() => '0x'))
    setStart(startOptions(initial.data)[0] ?? 0)
  }, [initial.data]) // eslint-disable-line react-hooks/exhaustive-deps

  /** The tokens of the first pool a route can start from. */
  function startOptions(list: readonly PoolRef[]): (0 | 1)[] {
    if (list.length < 2) return [0, 1]
    return ([0, 1] as const).filter((i) => {
      try {
        resolveRoute(list, v4, (i === 0 ? list[0].token0 : list[0].token1).address)
        return true
      } catch {
        return false
      }
    })
  }

  const update = (next: PoolRef[], nextHookData: string[], nextStart?: 0 | 1) => {
    setPools(next)
    setHookData(nextHookData)
    setStart(nextStart ?? startOptions(next)[0] ?? 0)
    setPicking(undefined)
    navigate({ view: 'swap', pools: next.map((p) => p.id), chainId }, { replace: true })
  }
  const pick = (p: PoolRef) => {
    const i = picking ?? 0
    update(
      i >= pools.length ? [...pools, p] : pools.map((q, j) => (j === i ? p : q)),
      i >= pools.length ? [...hookData, '0x'] : hookData.map((h, j) => (j === i ? '0x' : h)),
    )
  }
  const remove = (i: number) => update(pools.filter((_, j) => j !== i), hookData.filter((_, j) => j !== i))
  // Swaps pool i with its neighbour (-1 up, +1 down); each pool keeps its own hookData.
  const move = (i: number, by: -1 | 1) => {
    const j = i + by
    const swapAt = <T,>(list: T[]) => list.map((x, k) => (k === i ? list[j] : k === j ? list[i] : x))
    update(swapAt(pools), swapAt(hookData))
  }
  // Reverses the route: the pools in the other order, starting from the token the route ended in.
  const flip = () => {
    if (!route.hops) return
    const end = route.hops[route.hops.length - 1].tokenOut.address.toLowerCase()
    const next = [...pools].reverse()
    update(next, [...hookData].reverse(), next[0].token0.address.toLowerCase() === end ? 0 : 1)
  }

  const states = usePoolStates(chainId, pools)
  const multi = pools.length > 1
  const options = startOptions(pools)
  const route = useMemo((): { hops?: RouteHop[]; error?: RouteError } => {
    if (!multi) return {}
    try {
      return { hops: resolveRoute(pools, v4, (start === 0 ? pools[0].token0 : pools[0].token1).address) }
    } catch (e) {
      if (e instanceof RouteError) return { error: e }
      throw e
    }
  }, [pools, start, v4, multi])
  const allRead = states.every((s) => s.data)
  const stateError = states.find((s) => s.error)?.error
  const onSwapped = () => {
    states.forEach((s) => s.refetch())
    setHistoryVersion((v) => v + 1)
  }

  const showPicker = picking !== undefined || (!pools.length && !linked)

  return (
    <>
      {!pools.length && (
        <div className="intro">
          <h1>{tr('Swap on exact pools')}</h1>
          <p className="muted">{tr('Paste a v4 PoolId or a v2/v3 pool address. Every swap goes straight to that pool through the Universal Router; v4 swaps can carry your own hookData. Add more pools to swap through up to {max} of them, mixing v2, v3 and v4, in one transaction.', { max: MAX_HOPS })}</p>
        </div>
      )}

      {linked && initial.isLoading && <div className="card muted cluster" role="status"><span className="spinner" aria-hidden /> {tr('Loading the pools in the link')}</div>}
      {linked && initial.error && (
        <div className="notice notice-danger" role="alert">{tr('Could not load the pools in the link: {error}', { error: errorMessage(initial.error).split('\n')[0] })}</div>
      )}

      {(showPicker || (linked && initial.error && !pools.length)) && (
        <PoolPicker chainId={chainId} onSelect={pick} onClose={pools.length ? () => setPicking(undefined) : undefined} />
      )}

      {pools.length > 0 && picking === undefined && (
        <>
          {pools.map((p, i) => {
            const hop = route.hops?.[i]
            return (
              <PoolStrip key={`${p.id}-${i}`} pool={p} state={states[i]?.data} onChange={() => setPicking(i)} onRemove={multi ? () => remove(i) : undefined}>
                {multi && (
                  <span className="cluster hop-line">
                    <span className="hop-index num">{i + 1}</span>
                    {hop && <span>{hop.tokenIn.symbol} → {hop.tokenOut.symbol}</span>}
                    {hop?.bridge && <span className="tag tag-accent">{hop.bridge === 'wrap' ? tr('wraps native first') : tr('unwraps to native first')}</span>}
                    {route.error?.hop === i && <span className="field-error" role="alert">{route.error.message}</span>}
                    <span className="cluster hop-move">
                      <button className="btn btn-ghost btn-icon btn-sm" disabled={i === 0} aria-label={tr('Move pool {n} up', { n: i + 1 })} onClick={() => move(i, -1)}><Icon.chevronUp /></button>
                      <button className="btn btn-ghost btn-icon btn-sm" disabled={i === pools.length - 1} aria-label={tr('Move pool {n} down', { n: i + 1 })} onClick={() => move(i, 1)}><Icon.chevronDown /></button>
                    </span>
                  </span>
                )}
              </PoolStrip>
            )
          })}

          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            {pools.length < MAX_HOPS
              ? <button className="btn btn-outline btn-sm" onClick={() => setPicking(pools.length)}>{tr('Add a pool')}</button>
              : <span className="subtle">{tr('A route has at most {max} pools', { max: MAX_HOPS })}</span>}
            {multi && options.length > 1 && (
              <div className="segmented" role="group" aria-label={tr('Start from')}>
                {[pools[0].token0, pools[0].token1].map((t, i) => (
                  <button key={t.address} aria-pressed={start === i} onClick={() => setStart(i as 0 | 1)}>{tr('From {symbol}', { symbol: t.symbol })}</button>
                ))}
              </div>
            )}
          </div>

          {!allRead ? (
            <div className="card card-raised muted cluster" role="status">
              {stateError ? tr('Could not read the pool state.') : <><span className="spinner" aria-hidden /> {tr('Reading pool state')}</>}
            </div>
          ) : !multi ? (
            <SwapForm chainId={chainId} pool={pools[0]} disabled={!isSwappable(states[0].data!)} onSwapped={onSwapped} onConnect={onConnect} />
          ) : route.hops ? (
            <RouteForm
              chainId={chainId}
              hops={route.hops}
              disabled={states.some((s) => !isSwappable(s.data!))}
              hookData={hookData}
              onHookData={(i, value) => setHookData(hookData.map((h, j) => (j === i ? value : h)))}
              onFlip={flip}
              onSwapped={onSwapped}
              onConnect={onConnect}
            />
          ) : (
            <div className="notice notice-danger" role="alert">{tr('These pools do not connect: change or remove pool {n}.', { n: (route.error?.hop ?? 0) + 1 })}</div>
          )}

          {pools.map((p, i) => (
            <PoolDetails
              key={`${p.id}-${i}`}
              pool={p}
              named={multi}
              state={states[i]?.data}
              error={states[i]?.error}
              refreshing={!!states[i]?.isFetching}
              onRefresh={() => states[i]?.refetch()}
            />
          ))}
        </>
      )}
      <SwapHistory chainId={chainId} version={historyVersion} />
    </>
  )
}
