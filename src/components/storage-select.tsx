import type { SheetScope } from '../lib/sheet-token'
import { sheetEnabled } from '../lib/address-book-sheet'

/**
 * Where an item is saved: in this browser only, or in the shared sheet for everyone (saving that needs the token).
 * Shown only when the shared sheet is configured.
 */
export function StorageSelect({ id, value, onChange }: { id: string; value: SheetScope; onChange: (scope: SheetScope) => void }) {
  if (!sheetEnabled) return null
  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="field-label">Saved</legend>
      <div className="cluster">
        <label className="cluster" htmlFor={`${id}-local`}>
          <input id={`${id}-local`} type="radio" name={id} checked={value === 'local'} onChange={() => onChange('local')} />
          <span>In this browser only</span>
        </label>
        <label className="cluster" htmlFor={`${id}-global`}>
          <input id={`${id}-global`} type="radio" name={id} checked={value === 'global'} onChange={() => onChange('global')} />
          <span>Shared with everyone</span>
        </label>
      </div>
      {value === 'global' && <span className="subtle">Changing a shared item asks for the sheet token.</span>}
    </fieldset>
  )
}

/** A short label for where an item is saved, for lists. */
export const storageLabel = (scope: SheetScope) => (scope === 'global' ? 'Shared' : 'This browser')
