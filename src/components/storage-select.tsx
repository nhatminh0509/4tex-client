import type { SheetScope } from '../lib/sheet-token'
import { sheetEnabled } from '../lib/address-book-sheet'
import { t, useT } from '../lib/i18n'

/**
 * Where an item is saved: in this browser only, or in the shared sheet for everyone (saving that needs the token).
 * The shared option is shown only when the shared sheet is configured. `pageOption` adds "this transaction only",
 * which is never saved: it is chosen with `pageSelected` and reported through `onPage`.
 */
export function StorageSelect({ id, value, onChange, pageOption = false, pageSelected = false, onPage }: {
  id: string
  value: SheetScope
  onChange: (scope: SheetScope) => void
  pageOption?: boolean
  pageSelected?: boolean
  onPage?: () => void
}) {
  const tr = useT()
  if (!sheetEnabled && !pageOption) return null
  const local = !pageSelected && value === 'local'
  const global = !pageSelected && value === 'global'
  return (
    <fieldset className="field" style={{ border: 0, padding: 0, margin: 0 }}>
      <legend className="field-label">{tr('Saved')}</legend>
      <div className="cluster">
        <label className="cluster" htmlFor={`${id}-local`}>
          <input id={`${id}-local`} type="radio" name={id} checked={local} onChange={() => onChange('local')} />
          <span>{tr('In this browser only')}</span>
        </label>
        {sheetEnabled && (
          <label className="cluster" htmlFor={`${id}-global`}>
            <input id={`${id}-global`} type="radio" name={id} checked={global} onChange={() => onChange('global')} />
            <span>{tr('Shared with everyone')}</span>
          </label>
        )}
        {pageOption && (
          <label className="cluster" htmlFor={`${id}-page`}>
            <input id={`${id}-page`} type="radio" name={id} checked={pageSelected} onChange={() => onPage?.()} />
            <span>{tr('This transaction only, not saved')}</span>
          </label>
        )}
      </div>
      {global && <span className="subtle">{tr('Changing a shared item asks for the sheet token.')}</span>}
      {pageSelected && <span className="subtle">{tr('Shown while this transaction is open. It is dropped when you leave the page or open another transaction.')}</span>}
    </fieldset>
  )
}

/** A short label for where an item is saved, for lists. */
export const storageLabel = (scope: SheetScope) => (scope === 'global' ? t('Shared') : t('This browser'))
