import { useState } from 'react'
import { answerSheetToken, useSheetTokenOpen } from '../lib/sheet-token'
import { Modal } from './ui'

/** The dialog that asks for the token before a change to the shared data; mounted once, opened by `requestSheetToken`. */
export function SheetTokenDialog() {
  const open = useSheetTokenOpen()
  if (!open) return null
  return <TokenForm />
}

function TokenForm() {
  const [token, setToken] = useState('')
  const cancel = () => answerSheetToken(undefined)
  return (
    <Modal title="Change the shared data" onClose={cancel}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (token.trim()) answerSheetToken(token.trim())
        }}
      >
        <p className="subtle" style={{ margin: 0 }}>
          This change is saved for every client. Enter the sheet token. It is used for this change only and is not stored.
        </p>
        <div className="field">
          <label className="field-label" htmlFor="sheet-token">Token</label>
          <input
            id="sheet-token" className="input" type="password" autoComplete="off" autoFocus
            value={token} onChange={(e) => setToken(e.target.value)}
          />
        </div>
        <div className="cluster">
          <button className="btn btn-accent" type="submit" disabled={!token.trim()}>Save shared change</button>
          <button className="btn btn-ghost" type="button" onClick={cancel}>Cancel</button>
        </div>
      </form>
    </Modal>
  )
}
