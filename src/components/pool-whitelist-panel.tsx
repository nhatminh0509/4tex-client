import { useState } from 'react'
import { usePublicClient } from 'wagmi'
import { isHex, zeroAddress, type Hex } from 'viem'
import { getV4Chain } from '../v4/chains'
import { detectPool, poolFeeLabel, type PoolRef } from '../pools/pool-ref'
import { sheetEnabled, useSheetError } from '../lib/address-book-sheet'
import { addPools, lastPoolWriteError, movePool, parsePoolInputs, removePool, setPoolHookData, type WhitelistPool } from '../lib/pool-whitelist'
import type { SheetScope } from '../lib/sheet-token'
import { useT } from '../lib/i18n'
import { errorMessage } from './swap-settings'
import { CopyButton, Icon, TokenAvatar, shortHex } from './ui'

const validHex = (h: string) => isHex(h) && h.length % 2 === 0

/** The pools Smart swap routes through on this network: add (paste many at once), remove, move, and set each hookData. */
export function PoolWhitelistPanel({ chainId, pools }: { chainId: number; pools: readonly WhitelistPool[] }) {
  const tr = useT()
  const client = usePublicClient({ chainId })
  const syncError = useSheetError()
  const [open, setOpen] = useState(pools.length === 0)
  const [text, setText] = useState('')
  const [scope, setScope] = useState<SheetScope>('local')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<string[]>([])

  async function add() {
    if (!client) return
    const { inputs, invalid } = parsePoolInputs(text)
    setBusy(true)
    const problems = invalid.map((s) => tr('{input}: not a v4 PoolId or a v2/v3 pool address', { input: s }))
    const v4 = getV4Chain(chainId)
    const found = await Promise.allSettled(inputs.map((s) => detectPool(client, v4, s)))
    const refs: PoolRef[] = []
    found.forEach((r, i) => {
      if (r.status === 'fulfilled') refs.push(r.value)
      else problems.push(`${inputs[i]}: ${errorMessage(r.reason).split('\n')[0]}`)
    })
    const saved = refs.length ? await addPools(chainId, refs.map((ref) => ({ ref })), scope) : true
    if (!saved) problems.push(tr('The pools were not saved to the shared sheet: {error}', { error: tr(lastPoolWriteError() ?? 'unknown error') }))
    setErrors(problems)
    // Keep only what still needs fixing in the box.
    if (saved) setText(problems.length ? inputs.filter((_, i) => found[i].status === 'rejected').concat(invalid).join('\n') : '')
    setBusy(false)
  }

  return (
    <section className="card" aria-label={tr('Pool whitelist')}>
      <button className="details-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="cluster">
          <strong>{tr('Pool whitelist')}</strong>
          <span className="tag">{tr('{count} pools', { count: pools.length })}</span>
        </span>
        <span style={{ transform: open ? 'rotate(180deg)' : undefined, display: 'inline-flex' }}><Icon.chevronDown /></span>
      </button>

      {open && (
        <div className="stack">
          {syncError && sheetEnabled && <div className="notice notice-warning" role="alert">{tr('Shared sheet: {error}', { error: syncError })}</div>}
          <div className="field">
            <label className="field-label" htmlFor="whitelist-add">{tr('Add pools: paste v4 PoolIds or v2/v3 pool addresses, one per line or as an array')}</label>
            <textarea id="whitelist-add" className="input mono" rows={3} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            {sheetEnabled ? (
              <div className="segmented segmented-sm" role="group" aria-label={tr('Keep in')}>
                <button aria-pressed={scope === 'local'} onClick={() => setScope('local')}>{tr('This browser')}</button>
                <button aria-pressed={scope === 'global'} onClick={() => setScope('global')}>{tr('Shared sheet')}</button>
              </div>
            ) : <span className="muted">{tr('Kept in this browser')}</span>}
            <button className="btn btn-outline btn-sm" disabled={busy || !text.trim() || !client} onClick={add}>
              {busy ? <><span className="spinner" aria-hidden /> {tr('Checking pools')}</> : tr('Add')}
            </button>
          </div>
          {errors.map((e) => <div key={e} className="field-error" role="alert">{e}</div>)}

          {pools.length === 0 && <p className="muted">{tr('No pools yet. Smart swap only routes through the pools listed here.')}</p>}
          {pools.map((p) => <WhitelistRow key={p.id} chainId={chainId} pool={p} />)}
        </div>
      )}
    </section>
  )
}

function WhitelistRow({ chainId, pool }: { chainId: number; pool: WhitelistPool }) {
  const tr = useT()
  const { ref } = pool
  const [hookText, setHookText] = useState<string>(pool.hookData)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const hook = ref.version === 'v4' && ref.key.hooks !== zeroAddress ? ref.key.hooks : undefined
  const run = async (action: () => Promise<boolean>) => {
    setBusy(true)
    setError(undefined)
    if (!(await action())) setError(tr(lastPoolWriteError() ?? 'unknown error'))
    setBusy(false)
  }
  const hookChanged = hookText !== pool.hookData

  return (
    <div className="pool-strip">
      <span className="pair-icons">
        <TokenAvatar chainId={chainId} symbol={ref.token0.symbol} address={ref.token0.address} />
        <TokenAvatar chainId={chainId} symbol={ref.token1.symbol} address={ref.token1.address} />
      </span>
      <div className="pool-strip-main">
        <span className="pool-strip-title">
          {ref.token0.symbol}/{ref.token1.symbol}
          <span className="tag">{ref.version}</span>
          <span className="tag">{poolFeeLabel(ref)}</span>
          <span className={`tag${pool.scope === 'global' ? ' tag-accent' : ''}`}>{pool.scope === 'global' ? tr('Shared') : tr('This browser')}</span>
        </span>
        <span className="cluster muted mono" style={{ gap: 'var(--space-1)' }}>
          <span title={ref.id}>{shortHex(ref.id)}</span>
          <CopyButton value={ref.id} label={tr('Copy {label}', { label: ref.version === 'v4' ? 'PoolId' : tr('Pool address') })} />
          {hook && <span title={hook}>· hook {shortHex(hook)}</span>}
        </span>
        {ref.version === 'v4' && (
          <span className="cluster">
            <input
              className="input mono" aria-label={tr('Default hookData of {pool}', { pool: `${ref.token0.symbol}/${ref.token1.symbol}` })}
              spellCheck={false} value={hookText} onChange={(e) => setHookText(e.target.value.trim())} style={{ flex: 1, minWidth: 0 }}
            />
            {hookChanged && (
              <button className="btn btn-outline btn-sm" disabled={busy || !validHex(hookText)} onClick={() => run(() => setPoolHookData(chainId, pool.id, hookText as Hex))}>{tr('Save')}</button>
            )}
          </span>
        )}
        {hookChanged && !validHex(hookText) && <span className="field-error">{tr('Even-length hex starting with 0x.')}</span>}
        {error && <span className="field-error" role="alert">{error}</span>}
      </div>
      <span className="cluster">
        {sheetEnabled && (
          <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => run(() => movePool(chainId, pool.id, pool.scope === 'global' ? 'local' : 'global'))}>
            {pool.scope === 'global' ? tr('Keep in this browser') : tr('Share')}
          </button>
        )}
        <button className="btn btn-ghost btn-icon btn-sm" disabled={busy} aria-label={tr('Remove {pool}', { pool: `${ref.token0.symbol}/${ref.token1.symbol} ${ref.version}` })} onClick={() => run(() => removePool(chainId, pool.id))}>
          <Icon.close />
        </button>
      </span>
    </div>
  )
}
