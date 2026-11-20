import { useEffect, useRef, useState } from 'react'
import { usePublicClient } from 'wagmi'
import { zeroAddress, type Address, type PublicClient } from 'viem'
import { getV4Chain } from '../v4/chains'
import { normalizePoolKey, poolIdOf, validatePoolKey, type PoolKey } from '../v4/pool-key'
import { fetchTokenInfo } from '../v4/tokens'
import { detectPool, poolFeeLabel, type PoolRef } from '../pools/pool-ref'
import { loadRecentPools, recentPoolId, saveRecentPool, type RecentPool } from '../lib/recent-pools'
import { useT } from '../lib/i18n'
import { Icon } from './ui'

/** The pool the swap card works on; any Uniswap version. */
export type SelectedPool = PoolRef

/** A v4 pool from a known PoolKey (no lookup). */
export async function poolFromKey(client: PublicClient, chainId: number, key: PoolKey, source: string): Promise<PoolRef> {
  const v4 = getV4Chain(chainId)
  const [token0, token1] = await Promise.all([fetchTokenInfo(client, v4.chain, key.currency0), fetchTokenInfo(client, v4.chain, key.currency1)])
  return { version: 'v4', chainId, id: poolIdOf(key), key, token0, token1, source }
}

/**
 * Reopens a pool from its PoolId or address, as kept in a URL. A v4 pool remembered with its PoolKey among the
 * recent pools needs no lookup (and may have no PositionManager position to look it up by).
 */
export async function loadPoolById(client: PublicClient, chainId: number, id: string): Promise<PoolRef> {
  const known = loadRecentPools(chainId).find((p) => p.key && poolIdOf(normalizePoolKey(p.key)).toLowerCase() === id.trim().toLowerCase())
  return known?.key ? poolFromKey(client, chainId, normalizePoolKey(known.key), 'recent') : detectPool(client, getV4Chain(chainId), id)
}

/** Remembers a pool among the recent pools, as the picker does when one is loaded. */
export function rememberPool(chainId: number, ref: PoolRef): RecentPool[] {
  const label = `${ref.token0.symbol}/${ref.token1.symbol} ${ref.version} ${poolFeeLabel(ref)}`
  return saveRecentPool(chainId, ref.version === 'v4' ? { label, version: 'v4', key: ref.key } : { label, version: ref.version, id: ref.id })
}

type KeyForm = { currency0: string; currency1: string; fee: string; tickSpacing: string; hooks: string }
const emptyForm: KeyForm = { currency0: zeroAddress, currency1: '', fee: '3000', tickSpacing: '60', hooks: zeroAddress }

export function PoolPicker({ chainId, onSelect, onClose }: { chainId: number; onSelect: (pool: SelectedPool) => void; onClose?: () => void }) {
  const tr = useT()
  const client = usePublicClient({ chainId })
  const [mode, setMode] = useState<'id' | 'key'>('id')
  const [poolIdInput, setPoolIdInput] = useState('')
  const [form, setForm] = useState<KeyForm>(emptyForm)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [recent, setRecent] = useState<RecentPool[]>(() => loadRecentPools(chainId))

  // Bumped on every load and chain change, so a lookup that finishes late is dropped instead of being
  // applied to whatever chain is selected by then.
  const requestId = useRef(0)
  const cancelLookup = () => {
    requestId.current++
    setBusy(false)
  }
  // Only a real chain change cancels: StrictMode re-runs effects on mount, which must not cancel anything.
  const lastChainId = useRef(chainId)
  useEffect(() => {
    if (lastChainId.current === chainId) return
    lastChainId.current = chainId
    cancelLookup()
    setRecent(loadRecentPools(chainId))
  }, [chainId])

  const formKey = (): PoolKey => ({
    currency0: form.currency0.trim() as Address,
    currency1: form.currency1.trim() as Address,
    fee: Number(form.fee),
    tickSpacing: Number(form.tickSpacing),
    hooks: (form.hooks.trim() || zeroAddress) as Address,
  })
  const keyErrors = mode === 'key' ? validatePoolKey(formKey()) : []

  const fromKey = (key: PoolKey, source: string) => {
    if (!client) throw new Error(tr('No RPC client for this chain'))
    return poolFromKey(client, chainId, key, source)
  }

  async function load(target?: RecentPool) {
    const id = ++requestId.current
    setError('')
    setBusy(true)
    try {
      if (!client) throw new Error(tr('No RPC client for this chain'))
      const v4 = getV4Chain(chainId)
      let ref: PoolRef
      if (target?.key) ref = await fromKey(normalizePoolKey(target.key), 'recent')
      else if (target?.id) ref = await detectPool(client, v4, target.id)
      else if (mode === 'key') {
        if (keyErrors.length) throw new Error(keyErrors.join('\n'))
        ref = await fromKey(normalizePoolKey(formKey()), 'pool key')
      } else ref = await detectPool(client, v4, poolIdInput)
      if (id !== requestId.current) return
      setRecent(rememberPool(chainId, ref))
      onSelect(ref)
    } catch (e) {
      // A cancelled lookup has already been reset by cancelLookup; it is not an error.
      if (id === requestId.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (id === requestId.current) setBusy(false)
    }
  }

  const set = (field: keyof KeyForm) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [field]: e.target.value })

  return (
    <section className="card card-raised" aria-labelledby="pool-title">
      <div className="card-head">
        <h2 className="card-title" id="pool-title">{tr('Choose a pool')}</h2>
        <div className="cluster">
          <div className="segmented" role="group" aria-label={tr('Pool input')}>
            <button aria-pressed={mode === 'id'} onClick={() => setMode('id')}>{tr('Paste')}</button>
            <button aria-pressed={mode === 'key'} onClick={() => setMode('key')}>{tr('v4 pool key')}</button>
          </div>
          {onClose && <button className="btn btn-ghost btn-icon" aria-label={tr('Close pool picker')} onClick={onClose}><Icon.close /></button>}
        </div>
      </div>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); load() }}>
        {mode === 'id' ? (
          <div className="field">
            <label className="field-label" htmlFor="pool-id">{tr('v4 PoolId or v2/v3 pool address')}</label>
            <input id="pool-id" className="input mono" value={poolIdInput} onChange={(e) => setPoolIdInput(e.target.value)} placeholder={tr('0x… (32-byte PoolId or 20-byte pool address)')} autoComplete="off" spellCheck={false} />
            <span className="subtle">{tr('A PoolId is looked up in the v4 PositionManager; a pool without any position there is entered on the v4 pool key tab. A pool address is read on-chain and must come from the official Uniswap v2 or v3 factory.')}</span>
          </div>
        ) : (
          <div className="grid-2">
            <div className="field"><label className="field-label" htmlFor="c0">currency0</label><input id="c0" className="input mono" value={form.currency0} onChange={set('currency0')} spellCheck={false} /></div>
            <div className="field"><label className="field-label" htmlFor="c1">currency1</label><input id="c1" className="input mono" value={form.currency1} onChange={set('currency1')} placeholder="0x…" spellCheck={false} /></div>
            <div className="field"><label className="field-label" htmlFor="fee">{tr('fee (8388608 = dynamic)')}</label><input id="fee" className="input mono" inputMode="numeric" value={form.fee} onChange={set('fee')} /></div>
            <div className="field"><label className="field-label" htmlFor="ts">tickSpacing</label><input id="ts" className="input mono" inputMode="numeric" value={form.tickSpacing} onChange={set('tickSpacing')} /></div>
            <div className="field" style={{ gridColumn: '1 / -1' }}><label className="field-label" htmlFor="hooks">hooks</label><input id="hooks" className="input mono" value={form.hooks} onChange={set('hooks')} spellCheck={false} /></div>
            {form.currency1 && keyErrors.map((e) => <div key={e} className="field-error" style={{ gridColumn: '1 / -1' }}>{e}</div>)}
            {form.currency1 && !keyErrors.length && <div className="subtle break" style={{ gridColumn: '1 / -1' }}>{tr('Pool ID')} {poolIdOf(normalizePoolKey(formKey()))}</div>}
          </div>
        )}
        <button type="submit" className="btn btn-accent btn-wide" disabled={busy}>
          {busy ? <><span className="spinner" aria-hidden /> {tr('Loading pool')}</> : tr('Load pool')}
        </button>
        {error && <div className="notice notice-danger" role="alert">{error}</div>}
      </form>
      {recent.length > 0 && (
        <div className="stack" style={{ marginTop: 'var(--space-4)', gap: 'var(--space-2)' }}>
          <span className="field-label">{tr('Recent pools')}</span>
          <div className="chip-row">
            {recent.map((p) => (
              <button key={recentPoolId(p)} className="chip" title={p.id ?? (p.key ? poolIdOf(p.key) : '')} disabled={busy} onClick={() => load(p)}>{p.version ? p.label : tr('{label} (v4)', { label: p.label })}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
