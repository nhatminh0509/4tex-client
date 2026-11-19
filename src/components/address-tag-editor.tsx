import { createContext, useContext, useState, useSyncExternalStore } from 'react'
import { V4_CHAINS } from '../v4/chains'
import { MAX_LABEL, colorCss, commitAddressTag, getAddressTag, scopeOfAddress, setPageTag } from '../lib/address-book'
import { useChainScope } from '../lib/chain-scope'
import { lowerAddress } from '../lib/address-case'
import { useT } from '../lib/i18n'
import type { SheetScope } from '../lib/sheet-token'
import { StorageSelect } from './storage-select'
import { Modal } from './ui'

// One editor for the whole app: any address calls `openAddressEditor`, the component mounted in App shows it.
type Editing = { address: string; pageOnly: boolean }
let editing: Editing | undefined
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
const setEditing = (target: Editing | undefined) => { editing = target; listeners.forEach((l) => l()) }

/** Inside the transaction page the editor also offers "this transaction only", which is never saved. */
export const PageTagsContext = createContext(false)
export const usePageOnlyTags = () => useContext(PageTagsContext)

export const openAddressEditor = (address: string, pageOnly = false) => setEditing({ address, pageOnly })

/**
 * The highlight switch: on means the address gets a color of its own (chosen by the app, never shared with
 * another address). `slot` is the color it already has, if any.
 */
export function HighlightSwitch({ checked, onChange, slot, id }: { checked: boolean; onChange: (on: boolean) => void; slot?: number; id: string }) {
  const tr = useT()
  const css = checked ? colorCss(slot) : undefined
  return (
    <label className="cluster" htmlFor={id} style={{ cursor: 'pointer' }}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{tr('Highlight with a color')}</span>
      <span className="book-dot" style={css ? { background: css } : undefined} aria-hidden />
      <span className="subtle">{checked ? (slot === undefined ? tr('a color is picked when you save') : tr('its own color')) : tr('no color')}</span>
    </label>
  )
}

/** Where a tag applies: every network, or the listed networks. */
export type Scope = 'all' | number[]

/** The networks a scope lists, as a tag stores them (`undefined` for every network). */
export const chainsOf = (scope: Scope): number[] | undefined => (scope === 'all' ? undefined : scope)

/** The scope a stored tag starts from. */
export const scopeOf = (chains: number[] | undefined): Scope => chains ?? 'all'

/** The "Applies on" choice: every network, or the networks ticked. */
export function ScopeSelect({ id, value, onChange }: { id: string; value: Scope; onChange: (scope: Scope) => void }) {
  const tr = useT()
  const listed = value === 'all' ? [] : value
  const toggle = (chainId: number) => onChange(listed.includes(chainId) ? listed.filter((c) => c !== chainId) : [...listed, chainId])
  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="field-label">{tr('Applies on')}</legend>
      <div className="cluster">
        <label className="cluster" htmlFor={`${id}-all`}>
          <input id={`${id}-all`} type="radio" name={id} checked={value === 'all'} onChange={() => onChange('all')} />
          <span>{tr('All networks')}</span>
        </label>
        <label className="cluster" htmlFor={`${id}-some`}>
          <input id={`${id}-some`} type="radio" name={id} checked={value !== 'all'} onChange={() => onChange([])} />
          <span>{tr('Selected networks')}</span>
        </label>
      </div>
      {value !== 'all' && (
        <div className="grid-2" style={{ marginTop: 'var(--space-2)' }}>
          {V4_CHAINS.map(({ chain }) => (
            <label key={chain.id} className="cluster">
              <input type="checkbox" checked={listed.includes(chain.id)} onChange={() => toggle(chain.id)} />
              <span>{chain.name}</span>
            </label>
          ))}
        </div>
      )}
      {value !== 'all' && listed.length === 0 && <span className="field-error">{tr('Tick at least one network, or choose all networks.')}</span>}
    </fieldset>
  )
}

function Editor({ address, pageOnly, onClose }: { address: string; pageOnly: boolean; onClose: () => void }) {
  const tr = useT()
  const chainId = useChainScope()
  const existing = getAddressTag(address, chainId)
  const [label, setLabel] = useState(existing?.label ?? '')
  const [highlight, setHighlight] = useState(existing?.slot !== undefined)
  const [scope, setScope] = useState<Scope>(scopeOf(existing?.chains))
  const [saved, setSaved] = useState<SheetScope>(scopeOfAddress(address) ?? 'local')
  // On the transaction page the default is not to save: the label applies to this transaction only.
  const [onPage, setOnPage] = useState(pageOnly)
  const [saving, setSaving] = useState(false)
  const empty = !label.trim() && !highlight
  const noNetwork = scope !== 'all' && scope.length === 0

  // "This transaction only" is applied in memory; the other choices save as before.
  const apply = async (input: { label?: string; highlight?: boolean; chains?: number[] }) => {
    if (onPage) { setPageTag(address, input); return true }
    return commitAddressTag(address, { ...input, scope: saved })
  }
  // Shared entries wait for the sheet, so the buttons stay disabled until the save answers.
  const run = async (input: Parameters<typeof apply>[0]) => {
    setSaving(true)
    try {
      if (await apply(input)) onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="stack"
      aria-busy={saving}
      onSubmit={(e) => {
        e.preventDefault()
        void run({ label, highlight, chains: chainsOf(scope) })
      }}
    >
      <div className="mono break subtle">{lowerAddress(address)}</div>
      <ScopeSelect id="addr-scope" value={scope} onChange={setScope} />
      <StorageSelect
        id="addr-storage" value={saved} onChange={(s) => { setSaved(s); setOnPage(false) }}
        pageOption={pageOnly} pageSelected={onPage} onPage={() => setOnPage(true)}
      />
      <div className="field">
        <label className="field-label" htmlFor="addr-label">{tr('Label')}</label>
        <input
          id="addr-label" className="input" autoComplete="off" autoFocus maxLength={MAX_LABEL}
          placeholder={tr('e.g. Treasury, my bot, router')} value={label} onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      <HighlightSwitch id="addr-highlight" checked={highlight} onChange={setHighlight} slot={existing?.slot} />
      <p className="subtle" style={{ margin: 0 }}>{tr('The color is chosen for you and no other address shares it; pointing at the address underlines it wherever it shows.')}</p>
      <div className="cluster">
        <button className="btn btn-soft btn-sm" type="submit" disabled={saving || noNetwork || (empty && !existing)}>
          {saving ? <><span className="spinner" aria-hidden /> {tr('Saving…')}</> : empty ? tr('Remove') : tr('Save')}
        </button>
        {existing && !empty && (
          <button className="btn btn-sm" type="button" disabled={saving} onClick={() => void run({})}>
            {tr('Remove label and highlight')}
          </button>
        )}
        <button className="btn btn-ghost btn-sm" type="button" disabled={saving} onClick={onClose}>{tr('Cancel')}</button>
      </div>
    </form>
  )
}

/** The dialog for labelling and coloring an address; mounted once, opened with `openAddressEditor`. */
export function AddressTagEditor() {
  const tr = useT()
  const target = useSyncExternalStore(subscribe, () => editing)
  if (!target) return null
  return (
    <Modal title={tr('Label this address')} onClose={() => setEditing(undefined)}>
      <Editor key={target.address} address={target.address} pageOnly={target.pageOnly} onClose={() => setEditing(undefined)} />
    </Modal>
  )
}
