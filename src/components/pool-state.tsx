import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { formatUnits, zeroAddress } from 'viem'
import { getV4Chain } from '../v4/chains'
import { DYNAMIC_FEE_FLAG } from '../v4/pool-key'
import { hookPermissions } from '../v4/hook-flags'
import { feePercent, priceFromSqrt } from '../v4/state-view'
import { poolFeeLabel } from '../pools/pool-ref'
import { isSwappable, readPoolStateFor, type PoolStateView } from '../pools/swap'
import type { SelectedPool } from './pool-picker'
import { CopyButton, Icon, TokenAvatar, shortHex } from './ui'
import { AddressText } from './tx-view/value-view'
import { lowerAddress } from '../lib/address-case'

export function usePoolState(chainId: number, pool: SelectedPool | undefined) {
  const client = usePublicClient({ chainId })
  return useQuery({
    queryKey: ['pool-state', chainId, pool?.version, pool?.id],
    enabled: !!client && !!pool,
    queryFn: () => readPoolStateFor(client!, getV4Chain(chainId), pool!),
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

const notSwappable = (state?: PoolStateView) => !!state && !isSwappable(state)

/** The pinned pool: every swap below goes to exactly this pool. */
export function PoolStrip({ pool, state, onChange }: { pool: SelectedPool; state?: PoolStateView; onChange: () => void }) {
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
            ? <span className="tag tag-accent">Hook <AddressText address={pool.key.hooks} short compact /></span>
            : <span className="tag">No hook</span>)}
          {notSwappable(state) && <span className="tag tag-danger">{state!.version === 'v2' ? 'Empty pair' : 'Not initialized'}</span>}
        </div>
        <span className="subtle mono pool-strip-meta">{getV4Chain(pool.chainId).chain.name} · {shortHex(pool.id, 10, 8)}</span>
      </div>
      <button className="btn btn-outline btn-sm" onClick={onChange}>Change</button>
    </div>
  )
}

export function PoolDetails({ pool, state, error, refreshing, onRefresh }: {
  pool: SelectedPool
  state?: PoolStateView
  error?: Error | null
  refreshing: boolean
  onRefresh: () => void
}) {
  const [open, setOpen] = useState(false)
  const price = state ? spotPrice(pool, state) : undefined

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
          {notSwappable(state) && (
            <div className="notice notice-danger">
              {state!.version === 'v2' ? 'This pair has no reserves, so it cannot be swapped.' : 'This pool is not initialized (sqrtPriceX96 is 0), so it cannot be swapped.'}
            </div>
          )}
          {state && !notSwappable(state) && <Metrics pool={pool} state={state} />}
          <div className="rows">
            <div className="row-kv">
              <span>{pool.version === 'v4' ? 'Pool ID' : 'Pool address'}</span>
              <span className="cluster" style={{ justifyContent: 'flex-end' }}><span className="mono">{shortHex(pool.id, 10, 8)}</span><CopyButton value={pool.id} label="Copy pool identifier" /></span>
            </div>
            {pool.version === 'v4' && (
              <>
                <div className="row-kv"><span>Fee field</span><span className="mono">{pool.key.fee === DYNAMIC_FEE_FLAG ? '0x800000 (dynamic)' : pool.key.fee}</span></div>
                <div className="row-kv"><span>Tick spacing</span><span className="mono">{pool.key.tickSpacing}</span></div>
                <div className="row-kv"><span>Hooks</span><span className="cluster" style={{ justifyContent: 'flex-end' }}>{pool.key.hooks !== zeroAddress ? <><AddressText address={pool.key.hooks} short /></> : <span className="mono">{shortHex(lowerAddress(pool.key.hooks), 8, 6)}</span>}</span></div>
              </>
            )}
            {pool.version === 'v3' && <div className="row-kv"><span>Tick spacing</span><span className="mono">{pool.tickSpacing}</span></div>}
            <div className="row-kv"><span>Found by</span><span>{pool.source}{state && ` · block ${state.blockNumber}`}</span></div>
          </div>
          {pool.version === 'v4' && <HookPermissions hooks={pool.key.hooks} />}
          <button className="btn btn-outline" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? <span className="spinner" aria-hidden /> : <Icon.refresh />} {refreshing ? 'Refreshing' : 'Refresh state'}
          </button>
        </div>
      )}
    </section>
  )
}

function Metrics({ pool, state }: { pool: SelectedPool; state: PoolStateView }) {
  if (state.version === 'v2') {
    return (
      <div className="grid-2">
        <Metric label={`Reserve ${pool.token0.symbol}`} value={formatUnits(state.reserve0, pool.token0.decimals)} />
        <Metric label={`Reserve ${pool.token1.symbol}`} value={formatUnits(state.reserve1, pool.token1.decimals)} />
        <Metric label="LP fee" value="0.3%" />
      </div>
    )
  }
  return (
    <div className="grid-2">
      <Metric label="Tick" value={state.tick.toLocaleString('en-US')} />
      <Metric label="Liquidity" value={state.liquidity.toString()} />
      {state.version === 'v4' && pool.version === 'v4' ? (
        <>
          <Metric label={pool.key.fee === DYNAMIC_FEE_FLAG ? 'LP fee (dynamic, current)' : 'LP fee'} value={feePercent(state.lpFee)} />
          <Metric label="Protocol fee (0→1 / 1→0, pips)" value={`${state.protocolFee & 0xfff} / ${state.protocolFee >> 12}`} />
        </>
      ) : (
        <>
          <Metric label="LP fee" value={poolFeeLabel(pool)} />
          <Metric label="Protocol fee (feeProtocol)" value={state.version === 'v3' ? `${state.feeProtocol & 0xf} / ${state.feeProtocol >> 4}` : '-'} />
        </>
      )}
      <div style={{ gridColumn: '1 / -1' }}><Metric label="sqrtPriceX96" value={state.sqrtPriceX96.toString()} /></div>
    </div>
  )
}

function HookPermissions({ hooks }: { hooks: `0x${string}` }) {
  const perms = hookPermissions(hooks)
  return (
    <div className="stack" style={{ gap: 'var(--space-2)' }}>
      <span className="field-label">Hook permissions</span>
      <div className="chip-row">
        {hooks === zeroAddress ? <span className="tag">No hook</span>
          : perms.length ? perms.map((p) => <span key={p} className="tag tag-accent">{p}</span>)
            : <span className="tag">Address has no flag bits</span>}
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
