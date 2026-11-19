import { useMemo, useRef, useState } from 'react'
import { getAddress, isAddress } from 'viem'
import { V4_BY_ID, V4_CHAINS } from '../v4/chains'
import {
  MAX_LABEL, colorCss, commitAddressTag, getAddressTag, listAddressTags, scopeOfAddress, useAddressBookSyncError,
  useAddressBookVersion, type TagScope,
} from '../lib/address-book'
import { t, useT } from '../lib/i18n'
import { HighlightSwitch, ScopeSelect, chainsOf, scopeOf, type Scope } from './address-tag-editor'
import { StorageSelect, storageLabel } from './storage-select'
import { CopyButton } from './ui'
import { lowerAddress } from '../lib/address-case'

const count = (n: number) => (n === 1 ? t('{count} address', { count: n }) : t('{count} addresses', { count: n }))
const networkName = (chainId: number) => V4_BY_ID.get(chainId)?.chain.name ?? t('Chain {id}', { id: chainId })
const appliesOn = (chains?: number[]) => (chains === undefined ? t('Every network') : chains.map(networkName).join(', '))

/** One address in the book: its color and label, the full address, what it is, and edit / delete. */
function Row({ address: stored, label, slot, chains, scope, onEdit }: {
  address: string
  label?: string
  slot?: number
  chains?: number[]
  scope: TagScope
  onEdit: () => void
}) {
  const tr = useT()
  const [confirming, setConfirming] = useState(false)
  // Tags are kept under the lowercase address, and it is shown that way too.
  const address = lowerAddress(stored)
  const css = colorCss(slot)
  return (
    <li className="tx-item">
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="cluster" style={{ minWidth: 0 }}>
          <span className="book-dot" style={css ? { background: css } : undefined} aria-label={css ? tr('Highlighted') : tr('Not highlighted')} />
          <strong className="break" style={css ? { color: `color-mix(in oklch, ${css} 78%, var(--text))` } : undefined}>{label ?? <span className="muted">{tr('(no label)')}</span>}</strong>
          <span className="mono break subtle" title={address}>{address}</span>
          <CopyButton value={address} label={tr('Copy address')} />
          <span className="tag">{appliesOn(chains)}</span>
          <span className="tag">{storageLabel(scope)}</span>
        </span>
        <span className="cluster">
          <button className="btn btn-sm" onClick={onEdit}>{tr('Edit')}</button>
          {confirming ? (
            <>
              <button className="btn btn-sm btn-danger" onClick={() => commitAddressTag(stored, { scope })}>{tr('Confirm delete')}</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)}>{tr('Keep')}</button>
            </>
          ) : <button className="btn btn-ghost btn-sm" onClick={() => setConfirming(true)}>{tr('Delete')}</button>}
        </span>
      </div>
    </li>
  )
}

/**
 * The address book: every address you gave a label or a color, in one place. An account's tag applies on every
 * network; a contract's applies on the network it was saved on. The list can show everything or one network.
 */
export function AddressBookPage() {
  const tr = useT()
  const version = useAddressBookVersion()
  const syncError = useAddressBookSyncError()
  // 'all' shows every entry; a network shows the accounts and the contracts saved on it.
  const [scope, setScope] = useState<'all' | number>('all')
  const entries = useMemo(() => (scope === 'all' ? listAddressTags() : listAddressTags(scope)), [version, scope])
  const everything = useMemo(() => listAddressTags(), [version])
  const [query, setQuery] = useState('')
  const [address, setAddress] = useState('')
  const [label, setLabel] = useState('')
  const [highlight, setHighlight] = useState(false)
  const [formScope, setFormScope] = useState<Scope>('all')
  const [storage, setStorage] = useState<TagScope>('local')
  const [saved, setSaved] = useState<string>()
  const [saving, setSaving] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  const addressRaw = address.trim()
  const addressValid = isAddress(addressRaw, { strict: false })
  const existing = addressValid ? getAddressTag(addressRaw) : undefined
  const canSave = addressValid && Boolean(label.trim() || highlight) && !(formScope !== 'all' && formScope.length === 0)
  const q = query.trim().toLowerCase()
  const shown = entries.filter((e) => !q || e.address.includes(q) || (e.tag.label ?? '').toLowerCase().includes(q))
  // Groups: the labels that apply on every network, then one group per network that has labels, in chain-table order.
  const groups = useMemo(() => {
    const all = shown.filter((e) => e.tag.chains === undefined)
    const chainIds = [...new Set(shown.flatMap((e) => e.tag.chains ?? []))]
      .sort((a, b) => (V4_CHAINS.findIndex((c) => c.chain.id === a) + 1 || 1e9) - (V4_CHAINS.findIndex((c) => c.chain.id === b) + 1 || 1e9))
    return [
      { key: 'all', title: tr('All networks'), items: all },
      ...chainIds.map((id) => ({ key: `chain-${id}`, title: networkName(id), items: shown.filter((e) => e.tag.chains?.includes(id)) })),
    ].filter((g) => g.items.length > 0)
  }, [shown, tr])

  const reset = () => { setAddress(''); setLabel(''); setHighlight(false); setFormScope('all'); setStorage('local') }
  const save = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!canSave) return
    const a = getAddress(addressRaw.toLowerCase())
    setSaving(true)
    try {
      if (!(await commitAddressTag(a, { label, highlight, chains: chainsOf(formScope), scope: storage }))) return
      const where = storageLabel(storage) === t('Shared') ? tr('Shared with everyone.') : tr('Kept in this browser.')
      setSaved(`${existing ? tr('Updated') : tr('Added')} ${label.trim() || a}. ${tr('Applies on')}: ${appliesOn(chainsOf(formScope))}. ${where}`)
      reset()
    } finally {
      setSaving(false)
    }
  }
  const edit = (a: string, tag: { label?: string; slot?: number; chains?: number[] }) => {
    setAddress(lowerAddress(a))
    setLabel(tag.label ?? '')
    setHighlight(tag.slot !== undefined)
    setFormScope(scopeOf(tag.chains))
    setStorage(scopeOfAddress(a) ?? 'local')
    setSaved(undefined)
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <>
      <div className="tx-page-head">
        <h1>{tr('Address book')}</h1>
        <span className="tag">{count(everything.length)}</span>
      </div>
      {syncError && <div className="notice notice-danger" role="alert">{tr('Not synced with the shared sheet: {error} Changes made here may not reach other clients until it answers.', { error: syncError })}</div>}
      <section className="card">
        <p className="muted" style={{ margin: 0 }}>
          {tr('Give an address a label, and turn its highlight on to give it a color of its own (chosen for you; no two addresses share one). Each entry is saved in this browser only, or shared with everyone through the shared sheet, which reaches the other clients within about 15 seconds; changing a shared entry asks for the sheet token each time. You choose where each label applies: every network, or only the networks you pick, since the same contract address can hold different code on another network. Wherever the address is shown it appears as its label, tinted with its color, with the address in a tooltip, and pointing at it underlines every other place that shows it. You can also label an address from the tag button next to it on any page.')}
        </p>
      </section>

      <form className="card stack" onSubmit={save} ref={formRef} aria-labelledby="book-form-title" aria-busy={saving}>
        <h2 className="card-title" id="book-form-title">{existing ? tr('Update address') : tr('Add an address')}</h2>
        <div className="grid-2">
          <div className="field">
            <label className="field-label" htmlFor="book-address">{tr('Address')}</label>
            <input
              id="book-address" className="input mono" spellCheck={false} autoComplete="off" placeholder="0x…"
              value={address} onChange={(e) => setAddress(e.target.value)} aria-invalid={Boolean(addressRaw) && !addressValid}
            />
            {addressRaw && !addressValid && <span className="field-error">{tr('Not a valid address.')}</span>}
          </div>
          <div className="field">
            <label className="field-label" htmlFor="book-label">{tr('Label')}</label>
            <input
              id="book-label" className="input" autoComplete="off" maxLength={MAX_LABEL} placeholder={tr('e.g. Treasury, my bot, router')}
              value={label} onChange={(e) => setLabel(e.target.value)}
            />
          </div>
        </div>
        <ScopeSelect id="book-scope-form" value={formScope} onChange={setFormScope} />
        <StorageSelect id="book-storage" value={storage} onChange={setStorage} />
        <HighlightSwitch id="book-highlight" checked={highlight} onChange={setHighlight} slot={existing?.slot} />
        <div className="cluster">
          <button className="btn btn-accent" type="submit" disabled={!canSave || saving}>
            {saving ? <><span className="spinner" aria-hidden /> {tr('Saving…')}</> : existing ? tr('Update') : tr('Add address')}
          </button>
          {(address || label || highlight) && <button className="btn btn-ghost" type="button" disabled={saving} onClick={reset}>{tr('Clear')}</button>}
          {existing && <span className="subtle">{tr('This address is already in the book; saving replaces its label and highlight.')}</span>}
          {addressValid && !label.trim() && !highlight && <span className="subtle">{tr('Give it a label or turn the highlight on.')}</span>}
        </div>
        {saved && <div className="notice notice-success" role="status">{saved}</div>}
      </form>

      <section className="card" aria-labelledby="book-list-title">
        <div className="card-head">
          <h2 className="card-title" id="book-list-title">{tr('Addresses')}</h2>
          <label className="cluster" htmlFor="book-scope">
            <span className="subtle">{tr('Show')}</span>
            <select id="book-scope" className="input" value={scope} onChange={(e) => setScope(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
              <option value="all">{tr('All networks')}</option>
              {V4_CHAINS.map(({ chain }) => <option key={chain.id} value={chain.id}>{chain.name}</option>)}
            </select>
          </label>
        </div>
        <div className="field" style={{ marginBottom: 'var(--space-3)' }}>
          <label className="sr-only" htmlFor="book-search">{tr('Search the address book')}</label>
          <input id="book-search" className="input" type="search" placeholder={tr('Search by label or address')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        {shown.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>{everything.length === 0 ? tr('No addresses yet. Add one above, or use the tag button next to any address.') : tr('No address matches.')}</p>
        ) : (
          <div className="stack">
            {groups.map((g) => (
              <div key={g.key} className="stack" style={{ gap: 'var(--space-2)' }}>
                <div className="cluster" style={{ justifyContent: 'space-between' }}>
                  <h3 className="card-title" style={{ margin: 0 }}>{g.title}</h3>
                  <span className="subtle">{count(g.items.length)}</span>
                </div>
                <ul className="tx-list">
                  {g.items.map((e) => (
                    <Row key={e.address} address={e.address} label={e.tag.label} slot={e.tag.slot} chains={e.tag.chains} scope={e.scope} onEdit={() => edit(e.address, e.tag)} />
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  )
}
