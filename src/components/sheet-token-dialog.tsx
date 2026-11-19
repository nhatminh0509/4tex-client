import { useState } from 'react'
import { answerSheetToken, useSheetTokenOpen } from '../lib/sheet-token'
import { useT } from '../lib/i18n'
import { Modal } from './ui'

/** The dialog that asks for the token before a change to the shared data; mounted once, opened by `requestSheetToken`. */
export function SheetTokenDialog() {
  const open = useSheetTokenOpen()
  if (!open) return null
  return <TokenForm />
}

function TokenForm() {
  const tr = useT()
  const [token, setToken] = useState('')
  const cancel = () => answerSheetToken(undefined)
  return (
    <Modal title={tr('Change the shared data')} onClose={cancel}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (token.trim()) answerSheetToken(token.trim())
        }}
      >
        <p className="subtle" style={{ margin: 0 }}>
          {tr('This change is saved for every client. Enter the sheet token. It is used for this change only and is not stored.')}
        </p>
        <div className="field">
          <label className="field-label" htmlFor="sheet-token">{tr('Token')}</label>
          <input
            id="sheet-token" className="input" type="password" autoComplete="off" autoFocus
            value={token} onChange={(e) => setToken(e.target.value)}
          />
        </div>
        <div className="cluster">
          <button className="btn btn-accent" type="submit" disabled={!token.trim()}>{tr('Save shared change')}</button>
          <button className="btn btn-ghost" type="button" onClick={cancel}>{tr('Cancel')}</button>
        </div>
      </form>
    </Modal>
  )
}
