import { useEffect, useRef, useState } from 'react'
import { usePublicClient } from 'wagmi'
import { zeroAddress, type Address } from 'viem'
import { getV4Chain } from '../v4/chains'
import { normalizePoolKey, poolIdOf, validatePoolKey, type LogScanProgress, type PoolKey } from '../v4/pool-key'
import { fetchTokenInfo } from '../v4/tokens'
import { detectPool, poolFeeLabel, type PoolRef } from '../pools/pool-ref'
import { loadRecentPools, recentPoolId, saveRecentPool, type RecentPool } from '../lib/recent-pools'
import { Icon } from './ui'

/** The pool the swap card works on; any Uniswap version. */
export type SelectedPool = PoolRef

type KeyForm = { currency0: string; currency1: string; fee: string; tickSpacing: string; hooks: string }
const emptyForm: KeyForm = { currency0: zeroAddress, currency1: '', fee: '3000', tickSpacing: '60', hooks: zeroAddress }

export function PoolPicker({ chainId, onSelect, onClose, initialId }: { chainId: number; onSelect: (pool: SelectedPool) => void; onClose?: () => void; initialId?: string }) {
  const client = usePublicClient({ chainId })
  const [mode, setMode] = useState<'id' | 'key'>('id')
  const [poolIdInput, setPoolIdInput] = useState('')
  const [form, setForm] = useState<KeyForm>(emptyForm)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<LogScanProgress>()
  const [recent, setRecent] = useState<RecentPool[]>(() => loadRecentPools(chainId))

  // Bumped on every load and chain change, so a lookup that finishes late is dropped instead of being
  // applied to whatever chain is selected by then.
  const requestId = useRef(0)
  const controller = useRef<AbortController | undefined>(undefined)
  const cancelLookup = () => {
    requestId.current++
    controller.current?.abort()
    setBusy(false)
    setProgress(undefined)
  }
  useEffect(() => {
    cancelLookup()
    setRecent(loadRecentPools(chainId))
  }, [chainId])
  // A pool named in the URL is looked up once, when the client is ready.
  const autoLoaded = useRef(false)
  useEffect(() => {
    if (!initialId || !client || autoLoaded.current) return
    autoLoaded.current = true
    load({ label: initialId, id: initialId })
  }, [initialId, client]) // eslint-disable-line react-hooks/exhaustive-deps

  const formKey = (): PoolKey => ({
    currency0: form.currency0.trim() as Address,
    currency1: form.currency1.trim() as Address,
    fee: Number(form.fee),
    tickSpacing: Number(form.tickSpacing),
    hooks: (form.hooks.trim() || zeroAddress) as Address,
  })
  const keyErrors = mode === 'key' ? validatePoolKey(formKey()) : []

  /** A v4 pool from a known PoolKey (no lookup). */
  async function fromKey(key: PoolKey, source: string): Promise<PoolRef> {
    if (!client) throw new Error('No RPC client for this chain')
    const v4 = getV4Chain(chainId)
    const [token0, token1] = await Promise.all([fetchTokenInfo(client, v4.chain, key.currency0), fetchTokenInfo(client, v4.chain, key.currency1)])
    return { version: 'v4', chainId, id: poolIdOf(key), key, token0, token1, source }
  }

  async function load(target?: RecentPool) {
    const id = ++requestId.current
    const abort = new AbortController()
    controller.current?.abort()
    controller.current = abort
    setError('')
    setProgress(undefined)
    setBusy(true)
    try {
      if (!client) throw new Error('No RPC client for this chain')
      const v4 = getV4Chain(chainId)
      const onProgress = (p: LogScanProgress) => { if (id === requestId.current) setProgress(p) }
      let ref: PoolRef
      if (target?.key) ref = await fromKey(normalizePoolKey(target.key), 'recent')
      else if (target?.id) ref = await detectPool(client, v4, target.id, onProgress, abort.signal)
      else if (mode === 'key') {
        if (keyErrors.length) throw new Error(keyErrors.join('\n'))
        ref = await fromKey(normalizePoolKey(formKey()), 'pool key')
      } else ref = await detectPool(client, v4, poolIdInput, onProgress, abort.signal)
      if (id !== requestId.current) return
      const label = `${ref.token0.symbol}/${ref.token1.symbol} ${ref.version} ${poolFeeLabel(ref)}`
      setRecent(saveRecentPool(chainId, ref.version === 'v4'
        ? { label, version: 'v4', key: ref.key }
        : { label, version: ref.version, id: ref.id }))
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
        <h2 className="card-title" id="pool-title">Choose a pool</h2>
        <div className="cluster">
          <div className="segmented" role="group" aria-label="Pool input">
            <button aria-pressed={mode === 'id'} onClick={() => setMode('id')}>Paste</button>
            <button aria-pressed={mode === 'key'} onClick={() => setMode('key')}>v4 pool key</button>
          </div>
          {onClose && <button className="btn btn-ghost btn-icon" aria-label="Close pool picker" onClick={onClose}><Icon.close /></button>}
        </div>
      </div>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); load() }}>
        {mode === 'id' ? (
          <div className="field">
            <label className="field-label" htmlFor="pool-id">v4 PoolId or v2/v3 pool address</label>
            <input id="pool-id" className="input mono" value={poolIdInput} onChange={(e) => setPoolIdInput(e.target.value)} placeholder="0x… (32-byte PoolId or 20-byte pool address)" autoComplete="off" spellCheck={false} />
            <span className="subtle">A PoolId is looked up in the v4 PositionManager, then Initialize logs. A pool address is read on-chain and must come from the official Uniswap v2 or v3 factory.</span>
          </div>
        ) : (
          <div className="grid-2">
            <div className="field"><label className="field-label" htmlFor="c0">currency0</label><input id="c0" className="input mono" value={form.currency0} onChange={set('currency0')} spellCheck={false} /></div>
            <div className="field"><label className="field-label" htmlFor="c1">currency1</label><input id="c1" className="input mono" value={form.currency1} onChange={set('currency1')} placeholder="0x…" spellCheck={false} /></div>
            <div className="field"><label className="field-label" htmlFor="fee">fee (8388608 = dynamic)</label><input id="fee" className="input mono" inputMode="numeric" value={form.fee} onChange={set('fee')} /></div>
            <div className="field"><label className="field-label" htmlFor="ts">tickSpacing</label><input id="ts" className="input mono" inputMode="numeric" value={form.tickSpacing} onChange={set('tickSpacing')} /></div>
            <div className="field" style={{ gridColumn: '1 / -1' }}><label className="field-label" htmlFor="hooks">hooks</label><input id="hooks" className="input mono" value={form.hooks} onChange={set('hooks')} spellCheck={false} /></div>
            {form.currency1 && keyErrors.map((e) => <div key={e} className="field-error" style={{ gridColumn: '1 / -1' }}>{e}</div>)}
            {form.currency1 && !keyErrors.length && <div className="subtle break" style={{ gridColumn: '1 / -1' }}>Pool ID {poolIdOf(normalizePoolKey(formKey()))}</div>}
          </div>
        )}
        <button type="submit" className="btn btn-accent btn-wide" disabled={busy}>
          {busy ? <><span className="spinner" aria-hidden /> Loading pool</> : 'Load pool'}
        </button>
        {progress && busy && (
          <div className="cluster">
            <span className="subtle num">Scanning Initialize logs: blocks {progress.from.toString()}–{progress.to.toString()} of {progress.head.toString()}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={cancelLookup}>Cancel scan</button>
          </div>
        )}
        {error && <div className="notice notice-danger" role="alert">{error}</div>}
      </form>
      {recent.length > 0 && (
        <div className="stack" style={{ marginTop: 'var(--space-4)', gap: 'var(--space-2)' }}>
          <span className="field-label">Recent pools</span>
          <div className="chip-row">
            {recent.map((p) => (
              <button key={recentPoolId(p)} className="chip" title={p.id ?? (p.key ? poolIdOf(p.key) : '')} disabled={busy} onClick={() => load(p)}>{p.version ? p.label : `${p.label} (v4)`}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
