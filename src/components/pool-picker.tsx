import { useEffect, useRef, useState } from 'react'
import { usePublicClient } from 'wagmi'
import { isHex, zeroAddress, type Address, type Hex } from 'viem'
import { getV4Chain } from '../v4/chains'
import { normalizePoolKey, poolIdOf, poolKeyFromId, validatePoolKey, type LogScanProgress, type PoolKey } from '../v4/pool-key'
import { fetchTokenInfo, type TokenInfo } from '../v4/tokens'
import { loadRecentPools, saveRecentPool, type RecentPool } from '../lib/recent-pools'
import { Icon } from './ui'

export type SelectedPool = { chainId: number; key: PoolKey; poolId: Hex; token0: TokenInfo; token1: TokenInfo; source: string }

type KeyForm = { currency0: string; currency1: string; fee: string; tickSpacing: string; hooks: string }
const emptyForm: KeyForm = { currency0: zeroAddress, currency1: '', fee: '3000', tickSpacing: '60', hooks: zeroAddress }

export function PoolPicker({ chainId, onSelect, onClose }: { chainId: number; onSelect: (pool: SelectedPool) => void; onClose?: () => void }) {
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
  useEffect(() => {
    requestId.current++
    setRecent(loadRecentPools(chainId))
    setBusy(false)
    setProgress(undefined)
  }, [chainId])

  const formKey = (): PoolKey => ({
    currency0: form.currency0.trim() as Address,
    currency1: form.currency1.trim() as Address,
    fee: Number(form.fee),
    tickSpacing: Number(form.tickSpacing),
    hooks: (form.hooks.trim() || zeroAddress) as Address,
  })
  const keyErrors = mode === 'key' ? validatePoolKey(formKey()) : []

  async function finish(key: PoolKey, source: string, id: number) {
    if (!client) throw new Error('No RPC client for this chain')
    const v4 = getV4Chain(chainId)
    const [token0, token1] = await Promise.all([
      fetchTokenInfo(client, v4.chain, key.currency0),
      fetchTokenInfo(client, v4.chain, key.currency1),
    ])
    if (id !== requestId.current) return
    const feeLabel = key.fee === 0x800000 ? 'dynamic' : `${key.fee / 10_000}%`
    setRecent(saveRecentPool(chainId, { label: `${token0.symbol}/${token1.symbol} ${feeLabel}`, key }))
    onSelect({ chainId, key, poolId: poolIdOf(key), token0, token1, source })
  }

  async function load(target?: { key: PoolKey }) {
    const id = ++requestId.current
    setError('')
    setProgress(undefined)
    setBusy(true)
    try {
      if (target) return await finish(normalizePoolKey(target.key), 'recent', id)
      if (mode === 'key') {
        if (keyErrors.length) throw new Error(keyErrors.join('\n'))
        return await finish(normalizePoolKey(formKey()), 'pool key', id)
      }
      const poolId = poolIdInput.trim()
      if (!isHex(poolId) || poolId.length !== 66) throw new Error('PoolId must be a 32-byte hex string')
      if (!client) throw new Error('No RPC client for this chain')
      const found = await poolKeyFromId(client, getV4Chain(chainId), poolId as Hex, (p) => id === requestId.current && setProgress(p))
      await finish(found.key, found.source, id)
    } catch (e) {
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
            <button aria-pressed={mode === 'id'} onClick={() => setMode('id')}>Pool ID</button>
            <button aria-pressed={mode === 'key'} onClick={() => setMode('key')}>Pool key</button>
          </div>
          {onClose && <button className="btn btn-ghost btn-icon" aria-label="Close pool picker" onClick={onClose}><Icon.close /></button>}
        </div>
      </div>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); load() }}>
        {mode === 'id' ? (
          <div className="field">
            <label className="field-label" htmlFor="pool-id">Pool ID</label>
            <input id="pool-id" className="input mono" value={poolIdInput} onChange={(e) => setPoolIdInput(e.target.value)} placeholder="0x96d4b53a38337a57…" autoComplete="off" spellCheck={false} />
            <span className="subtle">Looked up with PositionManager.poolKeys, then Initialize logs if needed.</span>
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
        <button type="submit" className="btn btn-accent btn-block" disabled={busy}>
          {busy ? <><span className="spinner" aria-hidden /> Loading pool</> : 'Load pool'}
        </button>
        {progress && busy && (
          <div className="subtle num">Scanning Initialize logs: blocks {progress.from.toString()}–{progress.to.toString()} of {progress.head.toString()}</div>
        )}
        {error && <div className="notice notice-danger" role="alert">{error}</div>}
      </form>
      {recent.length > 0 && (
        <div className="stack" style={{ marginTop: 'var(--space-4)', gap: 'var(--space-2)' }}>
          <span className="field-label">Recent pools</span>
          <div className="chip-row">
            {recent.map((p) => (
              <button key={poolIdOf(p.key)} className="chip" title={poolIdOf(p.key)} disabled={busy} onClick={() => load({ key: p.key })}>{p.label}</button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
