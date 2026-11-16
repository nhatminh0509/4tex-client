import { useState, useSyncExternalStore } from 'react'
import { V4_CHAINS } from '../v4/chains'
import { MAX_LABEL, colorCss, commitAddressTag, getAddressTag, scopeOfAddress } from '../lib/address-book'
import { useChainScope } from '../lib/chain-scope'
import type { SheetScope } from '../lib/sheet-token'
import { lowerAddress } from '../lib/address-case'
import { StorageSelect } from './storage-select'
import { Modal } from './ui'

// One editor for the whole app: any address calls `openAddressEditor`, the component mounted in App shows it.
let editing: string | undefined
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
const setEditing = (address: string | undefined) => { editing = address; listeners.forEach((l) => l()) }

export const openAddressEditor = (address: string) => setEditing(address)

/**
 * The highlight switch: on means the address gets a color of its own (chosen by the app, never shared with
 * another address). `slot` is the color it already has, if any.
 */
export function HighlightSwitch({ checked, onChange, slot, id }: { checked: boolean; onChange: (on: boolean) => void; slot?: number; id: string }) {
  const css = checked ? colorCss(slot) : undefined
  return (
    <label className="cluster" htmlFor={id} style={{ cursor: 'pointer' }}>
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>Highlight with a color</span>
      <span className="book-dot" style={css ? { background: css } : undefined} aria-hidden />
      <span className="subtle">{checked ? (slot === undefined ? 'a color is picked when you save' : 'its own color') : 'no color'}</span>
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
  const listed = value === 'all' ? [] : value
  const toggle = (chainId: number) => onChange(listed.includes(chainId) ? listed.filter((c) => c !== chainId) : [...listed, chainId])
  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="field-label">Applies on</legend>
      <div className="cluster">
        <label className="cluster" htmlFor={`${id}-all`}>
          <input id={`${id}-all`} type="radio" name={id} checked={value === 'all'} onChange={() => onChange('all')} />
          <span>All networks</span>
        </label>
        <label className="cluster" htmlFor={`${id}-some`}>
          <input id={`${id}-some`} type="radio" name={id} checked={value !== 'all'} onChange={() => onChange([])} />
          <span>Selected networks</span>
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
      {value !== 'all' && listed.length === 0 && <span className="field-error">Tick at least one network, or choose all networks.</span>}
    </fieldset>
  )
}

function Editor({ address, onClose }: { address: string; onClose: () => void }) {
  const chainId = useChainScope()
  const existing = getAddressTag(address, chainId)
  const [label, setLabel] = useState(existing?.label ?? '')
  const [highlight, setHighlight] = useState(existing?.slot !== undefined)
  const [scope, setScope] = useState<Scope>(scopeOf(existing?.chains))
  const [saved, setSaved] = useState<SheetScope>(scopeOfAddress(address) ?? 'local')
  const empty = !label.trim() && !highlight
  const noNetwork = scope !== 'all' && scope.length === 0

  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        if (await commitAddressTag(address, { label, highlight, chains: chainsOf(scope), scope: saved })) onClose()
      }}
    >
      <div className="mono break subtle">{lowerAddress(address)}</div>
      <ScopeSelect id="addr-scope" value={scope} onChange={setScope} />
      <StorageSelect id="addr-storage" value={saved} onChange={setSaved} />
      <div className="field">
        <label className="field-label" htmlFor="addr-label">Label</label>
        <input
          id="addr-label" className="input" autoComplete="off" autoFocus maxLength={MAX_LABEL}
          placeholder="e.g. Treasury, my bot, router" value={label} onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      <HighlightSwitch id="addr-highlight" checked={highlight} onChange={setHighlight} slot={existing?.slot} />
      <p className="subtle" style={{ margin: 0 }}>The color is chosen for you and no other address shares it; pointing at the address underlines it wherever it shows.</p>
      <div className="cluster">
        <button className="btn btn-soft btn-sm" type="submit" disabled={noNetwork || (empty && !existing)}>{empty ? 'Remove' : 'Save'}</button>
        {existing && !empty && (
          <button className="btn btn-sm" type="button" onClick={async () => { if (await commitAddressTag(address, { scope: saved })) onClose() }}>
            Remove label and highlight
          </button>
        )}
        <button className="btn btn-ghost btn-sm" type="button" onClick={onClose}>Cancel</button>
      </div>
    </form>
  )
}

/** The dialog for labelling and coloring an address; mounted once, opened with `openAddressEditor`. */
export function AddressTagEditor() {
  const address = useSyncExternalStore(subscribe, () => editing)
  if (!address) return null
  return (
    <Modal title="Label this address" onClose={() => setEditing(undefined)}>
      <Editor key={address} address={address} onClose={() => setEditing(undefined)} />
    </Modal>
  )
}
