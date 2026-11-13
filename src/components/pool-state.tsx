import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { zeroAddress } from 'viem'
import { getV4Chain } from '../v4/chains'
import { DYNAMIC_FEE_FLAG } from '../v4/pool-key'
import { hookPermissions } from '../v4/hook-flags'
import { feePercent, priceFromSqrt, readPoolState, type PoolState } from '../v4/state-view'
import type { SelectedPool } from './pool-picker'
import { CopyButton, Icon, TokenAvatar, shortHex } from './ui'

export function usePoolState(chainId: number, pool: SelectedPool | undefined) {
  const client = usePublicClient({ chainId })
  return useQuery({
    queryKey: ['pool-state', chainId, pool?.poolId],
    enabled: !!client && !!pool,
    queryFn: () => readPoolState(client!, getV4Chain(chainId), pool!.poolId),
  })
}

const fmt = (n: number) => (n === 0 ? '0' : Math.abs(n) >= 1e-4 && Math.abs(n) < 1e9 ? Number(n.toPrecision(8)).toLocaleString('en-US', { maximumFractionDigits: 8 }) : n.toExponential(6))

const feeLabel = (pool: SelectedPool) => (pool.key.fee === DYNAMIC_FEE_FLAG ? 'Dynamic fee' : feePercent(pool.key.fee))

/** The pinned pool: every swap below goes to exactly this pool. */
export function PoolStrip({ pool, state, onChange }: { pool: SelectedPool; state?: PoolState; onChange: () => void }) {
  const hasHook = pool.key.hooks !== zeroAddress
  const uninitialized = !!state && state.sqrtPriceX96 === 0n
  return (
    <div className="pool-strip">
      <div className="pair-icons">
        <TokenAvatar chainId={pool.chainId} symbol={pool.token0.symbol} address={pool.token0.address} size={28} />
        <TokenAvatar chainId={pool.chainId} symbol={pool.token1.symbol} address={pool.token1.address} size={28} />
      </div>
      <div className="pool-strip-main">
        <div className="pool-strip-title">
          <span>{pool.token0.symbol} / {pool.token1.symbol}</span>
          <span className="tag">{feeLabel(pool)}</span>
          {hasHook ? <span className="tag tag-accent" title={pool.key.hooks}>Hook {shortHex(pool.key.hooks, 6, 4)}</span> : <span className="tag">No hook</span>}
          {uninitialized && <span className="tag tag-danger">Not initialized</span>}
        </div>
        <span className="subtle mono pool-strip-meta">{getV4Chain(pool.chainId).chain.name} · {shortHex(pool.poolId, 10, 8)}</span>
      </div>
      <button className="btn btn-outline btn-sm" onClick={onChange}>Change</button>
    </div>
  )
}

export function PoolDetails({ pool, state, error, refreshing, onRefresh }: {
  pool: SelectedPool
  state?: PoolState
  error?: Error | null
  refreshing: boolean
  onRefresh: () => void
}) {
  const [open, setOpen] = useState(false)
  const perms = hookPermissions(pool.key.hooks)
  const dynamic = pool.key.fee === DYNAMIC_FEE_FLAG
  const initialized = !!state && state.sqrtPriceX96 > 0n
  const price = initialized ? priceFromSqrt(state.sqrtPriceX96, pool.token0.decimals, pool.token1.decimals) : undefined

  return (
    <section className="card">
      <button className="details-toggle" aria-expanded={open} aria-controls="pool-details" onClick={() => setOpen(!open)}>
        <span className="cluster">
          <strong>Pool state</strong>
          {price !== undefined && <span className="muted num">1 {pool.token0.symbol} = {fmt(price)} {pool.token1.symbol}</span>}
        </span>
        <Icon.chevronDown />
      </button>
      {error && <div className="notice notice-danger" style={{ marginTop: 'var(--space-2)' }}>{error.message.split('\n')[0]}</div>}
      {open && (
        <div id="pool-details" className="stack" style={{ marginTop: 'var(--space-3)' }}>
          {state && !initialized && <div className="notice notice-danger">This pool is not initialized (sqrtPriceX96 is 0), so it cannot be swapped.</div>}
          {state && initialized && (
            <div className="grid-2">
              <Metric label="Tick" value={state.tick.toLocaleString('en-US')} />
              <Metric label="Liquidity" value={state.liquidity.toString()} />
              <Metric label={dynamic ? 'LP fee (dynamic, current)' : 'LP fee'} value={feePercent(state.lpFee)} />
              <Metric label="Protocol fee (0→1 / 1→0, pips)" value={`${state.protocolFee & 0xfff} / ${state.protocolFee >> 12}`} />
              <div style={{ gridColumn: '1 / -1' }}><Metric label="sqrtPriceX96" value={state.sqrtPriceX96.toString()} /></div>
            </div>
          )}
          <div className="rows">
            <div className="row-kv"><span>Pool ID</span><span className="cluster" style={{ justifyContent: 'flex-end' }}><span className="mono">{shortHex(pool.poolId, 10, 8)}</span><CopyButton value={pool.poolId} label="Copy pool ID" /></span></div>
            <div className="row-kv"><span>Fee field</span><span className="mono">{dynamic ? '0x800000 (dynamic)' : pool.key.fee}</span></div>
            <div className="row-kv"><span>Tick spacing</span><span className="mono">{pool.key.tickSpacing}</span></div>
            <div className="row-kv"><span>Hooks</span><span className="cluster" style={{ justifyContent: 'flex-end' }}><span className="mono">{shortHex(pool.key.hooks, 8, 6)}</span>{pool.key.hooks !== zeroAddress && <CopyButton value={pool.key.hooks} label="Copy hook address" />}</span></div>
            <div className="row-kv"><span>Found by</span><span>{pool.source}{state && ` · block ${state.blockNumber}`}</span></div>
          </div>
          <div className="stack" style={{ gap: 'var(--space-2)' }}>
            <span className="field-label">Hook permissions</span>
            <div className="chip-row">
              {pool.key.hooks === zeroAddress ? <span className="tag">No hook</span>
                : perms.length ? perms.map((p) => <span key={p} className="tag tag-accent">{p}</span>)
                  : <span className="tag">Address has no flag bits</span>}
            </div>
          </div>
          <button className="btn btn-outline" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? <span className="spinner" aria-hidden /> : <Icon.refresh />} {refreshing ? 'Refreshing' : 'Refresh state'}
          </button>
        </div>
      )}
    </section>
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
