import { useId, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { formatUnits, zeroAddress } from 'viem'
import { getV4Chain } from '../v4/chains'
import { DYNAMIC_FEE_FLAG } from '../v4/pool-key'
import { hookPermissions } from '../v4/hook-flags'
import { feePercent, priceFromSqrt } from '../v4/state-view'
import { poolFeeLabel } from '../pools/pool-ref'
import { isSwappable, readPoolStateFor, type PoolStateView } from '../pools/swap'
import { useT } from '../lib/i18n'
import type { SelectedPool } from './pool-picker'
import { CopyButton, Icon, TokenAvatar, shortHex } from './ui'
import { AddressText, NamedAddress } from './tx-view/value-view'
import { lowerAddress } from '../lib/address-case'

export function usePoolState(chainId: number, pool: SelectedPool | undefined) {
  const client = usePublicClient({ chainId })
  return useQuery({
    queryKey: ['pool-state', chainId, pool?.version, pool?.id],
    enabled: !!client && !!pool,
    queryFn: () => readPoolStateFor(client!, getV4Chain(chainId), pool!),
  })
}

/** The state of each pool of a route, in order; shares its cache with `usePoolState`. */
export function usePoolStates(chainId: number, pools: readonly SelectedPool[]) {
  const client = usePublicClient({ chainId })
  return useQueries({
    queries: pools.map((pool) => ({
      queryKey: ['pool-state', chainId, pool.version, pool.id],
      enabled: !!client,
      queryFn: () => readPoolStateFor(client!, getV4Chain(chainId), pool),
    })),
  })
}

const fmt = (n: number) => (n === 0 ? '0' : Math.abs(n) >= 1e-4 && Math.abs(n) < 1e9 ? Number(n.toPrecision(8)).toLocaleString('en-US', { maximumFractionDigits: 8 }) : n.toExponential(6))

/** Price of token0 in token1. */
function spotPrice(pool: SelectedPool, state: PoolStateView): number | undefined {
  if (state.version === 'v2') {
    if (state.reserve0 === 0n) return undefined
    return Number(formatUnits(state.reserve1, pool.token1.decimals)) / Number(formatUnits(state.reserve0, pool.token0.decimals))
  }
  return state.sqrtPriceX96 > 0n ? priceFromSqrt(state.sqrtPriceX96, pool.token0.decimals, pool.token1.decimals) : undefined
}

/**
 * The price with the more valuable token as the base, so a pair reads `1 BTC = 65000 USDC` rather than `1 USDC = 0.000015 BTC`.
 * Without prices to compare, the token whose one unit is worth at least one unit of the other is the base.
 * `flipped` reads the same price with the other token as the base.
 */
function displayPrice(pool: SelectedPool, price: number, flipped: boolean): { base: string; quote: string; value: number } {
  const token0IsBase = (price >= 1) !== flipped
  return token0IsBase
    ? { base: pool.token0.symbol, quote: pool.token1.symbol, value: price }
    : { base: pool.token1.symbol, quote: pool.token0.symbol, value: 1 / price }
}

const notSwappable = (state?: PoolStateView) => !!state && !isSwappable(state)

/** The pinned pool: every swap below goes to exactly this pool. */
export function PoolStrip({ pool, state, onChange, onRemove, children }: {
  pool: SelectedPool
  state?: PoolStateView
  onChange: () => void
  /** Shown when the pool is one of several in a route. */
  onRemove?: () => void
  /** A line under the title, such as the pool's place in a route. */
  children?: React.ReactNode
}) {
  const tr = useT()
  const hasHook = pool.version === 'v4' && pool.key.hooks !== zeroAddress
  return (
    <div className="pool-strip">
      <div className="pair-icons">
        <TokenAvatar chainId={pool.chainId} symbol={pool.token0.symbol} address={pool.token0.address} size={28} />
        <TokenAvatar chainId={pool.chainId} symbol={pool.token1.symbol} address={pool.token1.address} size={28} />
      </div>
      <div className="pool-strip-main">
        <div className="pool-strip-title">
          <span>{pool.token0.symbol} / {pool.token1.symbol}</span>
          <span className="tag tag-accent">{pool.version}</span>
          <span className="tag">{poolFeeLabel(pool)}</span>
          {pool.version === 'v4' && (hasHook
            ? <span className="tag tag-accent cluster"><span>{tr('Hook')}</span><AddressText address={pool.key.hooks} short compact /></span>
            : <span className="tag">{tr('No hook')}</span>)}
          {notSwappable(state) && <span className="tag tag-danger">{state!.version === 'v2' ? tr('Empty pair') : tr('Not initialized')}</span>}
        </div>
        <span className="subtle mono pool-strip-meta">{getV4Chain(pool.chainId).chain.name} · {shortHex(pool.id, 10, 8)}</span>
        {children}
      </div>
      <button className="btn btn-outline btn-sm" onClick={onChange}>{tr('Change')}</button>
      {onRemove && <button className="btn btn-ghost btn-icon" aria-label={tr('Remove pool {pair}', { pair: `${pool.token0.symbol}/${pool.token1.symbol}` })} onClick={onRemove}><Icon.close /></button>}
    </div>
  )
}

export function PoolDetails({ pool, state, error, refreshing, onRefresh, named }: {
  pool: SelectedPool
  /** Names the pool in the title, for a page that shows several. */
  named?: boolean
  state?: PoolStateView
  error?: Error | null
  refreshing: boolean
  onRefresh: () => void
}) {
  const tr = useT()
  const [open, setOpen] = useState(false)
  const [flipped, setFlipped] = useState(false)
  const detailsId = useId()
  const price = state ? spotPrice(pool, state) : undefined
  const shown = price !== undefined && price > 0 ? displayPrice(pool, price, flipped) : undefined

  return (
    <section className="card">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minWidth: 0 }}>
          <strong>{tr('Pool state')}{named && ` · ${pool.token0.symbol}/${pool.token1.symbol} ${pool.version}`}</strong>
          {shown && (
            <>
              <span className="muted num">1 {shown.base} = {fmt(shown.value)} {shown.quote}</span>
              <button type="button" className="btn btn-ghost btn-sm" style={{ flexShrink: 0, color: 'var(--text-muted)' }} onClick={() => setFlipped(!flipped)} aria-label={tr('Flip the price direction')} title={tr('Show the price the other way round')}>
                <Icon.swap />
              </button>
            </>
          )}
        </div>
        <button className="details-toggle" style={{ width: 'auto', padding: 'var(--space-1)', flexShrink: 0 }} aria-expanded={open} aria-controls={detailsId} aria-label={open ? tr('Hide pool details') : tr('Show pool details')} onClick={() => setOpen(!open)}>
          <Icon.chevronDown />
        </button>
      </div>
      {error && <div className="notice notice-danger" style={{ marginTop: 'var(--space-2)' }}>{error.message.split('\n')[0]}</div>}
      {open && (
        <div id={detailsId} className="stack" style={{ marginTop: 'var(--space-3)' }}>
          {notSwappable(state) && (
            <div className="notice notice-danger">
              {state!.version === 'v2' ? tr('This pair has no reserves, so it cannot be swapped.') : tr('This pool is not initialized (sqrtPriceX96 is 0), so it cannot be swapped.')}
            </div>
          )}
          {state && !notSwappable(state) && <Metrics pool={pool} state={state} />}
          <div className="rows">
            <div className="row-kv">
              <span>{pool.version === 'v4' ? tr('Pool ID') : tr('Pool address')}</span>
              <span className="cluster" style={{ justifyContent: 'flex-end' }}><span className="mono">{shortHex(pool.id, 10, 8)}</span><CopyButton value={pool.id} label={tr('Copy pool identifier')} /></span>
            </div>
            {pool.version === 'v4' && (
              <>
                <div className="row-kv"><span>{tr('Fee field')}</span><span className="mono">{pool.key.fee === DYNAMIC_FEE_FLAG ? `0x800000 (${tr('dynamic')})` : pool.key.fee}</span></div>
                <div className="row-kv"><span>{tr('Tick spacing')}</span><span className="mono">{pool.key.tickSpacing}</span></div>
                <div className="row-kv"><span>{tr('Hooks')}</span><span className="cluster" style={{ justifyContent: 'flex-end' }}>{pool.key.hooks !== zeroAddress ? <NamedAddress address={pool.key.hooks} short chainId={pool.chainId} /> :<span className="mono">{shortHex(lowerAddress(pool.key.hooks), 8, 6)}</span>}</span></div>
              </>
            )}
            {pool.version === 'v3' && <div className="row-kv"><span>{tr('Tick spacing')}</span><span className="mono">{pool.tickSpacing}</span></div>}
            <div className="row-kv"><span>{tr('Found by')}</span><span>{pool.source}{state && ` · ${tr('block')} ${state.blockNumber}`}</span></div>
          </div>
          {pool.version === 'v4' && <HookPermissions hooks={pool.key.hooks} />}
          <button className="btn btn-outline" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? <span className="spinner" aria-hidden /> : <Icon.refresh />} {refreshing ? tr('Refreshing') : tr('Refresh state')}
          </button>
        </div>
      )}
    </section>
  )
}

function Metrics({ pool, state }: { pool: SelectedPool; state: PoolStateView }) {
  const tr = useT()
  if (state.version === 'v2') {
    return (
      <div className="grid-2">
        <Metric label={tr('Reserve {symbol}', { symbol: pool.token0.symbol })} value={formatUnits(state.reserve0, pool.token0.decimals)} />
        <Metric label={tr('Reserve {symbol}', { symbol: pool.token1.symbol })} value={formatUnits(state.reserve1, pool.token1.decimals)} />
        <Metric label={tr('LP fee')} value="0.3%" />
      </div>
    )
  }
  return (
    <div className="grid-2">
      <Metric label={tr('Tick')} value={state.tick.toLocaleString('en-US')} />
      <Metric label={tr('Liquidity')} value={state.liquidity.toString()} />
      {state.version === 'v4' && pool.version === 'v4' ? (
        <>
          <Metric label={pool.key.fee === DYNAMIC_FEE_FLAG ? tr('LP fee (dynamic, current)') : tr('LP fee')} value={feePercent(state.lpFee)} />
          <Metric label={tr('Protocol fee (0→1 / 1→0, pips)')} value={`${state.protocolFee & 0xfff} / ${state.protocolFee >> 12}`} />
        </>
      ) : (
        <>
          <Metric label={tr('LP fee')} value={poolFeeLabel(pool)} />
          <Metric label={tr('Protocol fee (feeProtocol)')} value={state.version === 'v3' ? `${state.feeProtocol & 0xf} / ${state.feeProtocol >> 4}` : '-'} />
        </>
      )}
      <div style={{ gridColumn: '1 / -1' }}><Metric label="sqrtPriceX96" value={state.sqrtPriceX96.toString()} /></div>
    </div>
  )
}

function HookPermissions({ hooks }: { hooks: `0x${string}` }) {
  const tr = useT()
  const perms = hookPermissions(hooks)
  return (
    <div className="stack" style={{ gap: 'var(--space-2)' }}>
      <span className="field-label">{tr('Hook permissions')}</span>
      <div className="chip-row">
        {hooks === zeroAddress ? <span className="tag">{tr('No hook')}</span>
          : perms.length ? perms.map((p) => <span key={p} className="tag tag-accent">{p}</span>)
            : <span className="tag">{tr('Address has no flag bits')}</span>}
      </div>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value}</div>
    </div>
  )
}
