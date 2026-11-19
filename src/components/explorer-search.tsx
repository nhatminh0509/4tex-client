import { useEffect, useState, type FormEvent } from 'react'
import { getAddress, isAddress, type Address, type Hex } from 'viem'
import { parseTxHash } from '../explorer/load-tx'
import { navigate } from '../lib/hash-route'
import { getV4Chain } from '../v4/chains'
import { useT } from '../lib/i18n'

/** What the explorer's search box points to: a transaction by its hash, or an address. */
export type ExplorerTarget = { view: 'tx'; hash: Hex } | { view: 'address'; address: Address }

export function parseExplorerQuery(text: string): ExplorerTarget | undefined {
  const value = text.trim()
  const hash = parseTxHash(value)
  if (hash) return { view: 'tx', hash }
  if (isAddress(value, { strict: false })) return { view: 'address', address: getAddress(value) }
  return undefined
}

/** The explorer's one search box: a transaction hash opens the transaction, an address opens the address. */
export function ExplorerSearch({ chainId, initial }: { chainId: number; initial?: string }) {
  const tr = useT()
  const [text, setText] = useState(initial ?? '')
  const [touched, setTouched] = useState(false)
  useEffect(() => { setText(initial ?? ''); setTouched(false) }, [initial])
  const target = parseExplorerQuery(text)
  const chain = getV4Chain(chainId).chain

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (target) navigate({ ...target, chainId })
  }

  return (
    <>
      <form className="tx-search-bar" onSubmit={submit} role="search">
        <label className="sr-only" htmlFor="explorer-search">{tr('Address or transaction hash on {chain}', { chain: chain.name })}</label>
        <input
          id="explorer-search" className="input mono" spellCheck={false} autoComplete="off"
          placeholder={tr('Search by address or transaction hash on {chain}', { chain: chain.name })}
          value={text} onChange={(e) => setText(e.target.value)} aria-invalid={touched && !target}
        />
        <button className="btn btn-accent" type="submit">{tr('View')}</button>
      </form>
      {touched && !target && (
        <span className="field-error">{tr('Enter an address (0x and 40 hex characters) or a transaction hash (0x and 64 hex characters).')}</span>
      )}
    </>
  )
}
