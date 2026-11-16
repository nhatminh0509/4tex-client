import { useMemo, useRef, useState, type ReactNode } from 'react'
import { V4_BY_ID } from '../v4/chains'
import { sheetEnabled, useSheetError } from '../lib/address-book-sheet'
import {
  abiNameTaken, commitAbiRecord, commitBind, commitRemoveAbi, listAbis, listBindings, parseAbiText, useAbiStoreVersion,
  type AbiRecord, type Binding,
} from '../lib/abi-store'
import type { SheetScope } from '../lib/sheet-token'
import { StorageSelect, storageLabel } from './storage-select'
import { describeAbi, matchesQuery, type AbiSummary } from '../explorer/abi-summary'
import { AbiAssignForm } from './abi-assign'
import { NamedAddress } from './tx-view/value-view'
import { shortHex } from './ui'
import { lowerAddress } from '../lib/address-case'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const chainName = (id: number) => V4_BY_ID.get(id)?.chain.name ?? `Chain ${id}`

function SelectorTable({ summary }: { summary: AbiSummary }) {
  const rows = [
    ...summary.functions.map((e) => ({ kind: 'function', ...e })),
    ...summary.events.map((e) => ({ kind: 'event', ...e })),
    ...summary.errors.map((e) => ({ kind: 'error', ...e })),
  ]
  return (
    <div className="table-wrap">
      <table className="decoded-table">
        <thead><tr><th>Kind</th><th>Signature</th><th>Selector</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="subtle">{r.kind}</td>
              <td className="mono break">{r.signature}</td>
              <td className="mono break">{r.selector}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** One ABI in the library: its name, what it contains, which contracts use it, and edit / delete. */
function AbiEntry({ record, summary, users, onEdit }: { record: AbiRecord; summary?: AbiSummary; users: Binding[]; onEdit: () => void }) {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  return (
    <li className="tx-item">
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="cluster">
          <strong>{record.name}</strong>
          <span className="tag">{storageLabel(record.scope)}</span>
          <span className="tag" title={users.map((u) => `${chainName(u.chainId)} ${lowerAddress(u.address)}`).join('\n') || 'No contract uses it; it still decodes by selector'}>
            {users.length === 0 ? 'No contracts' : `Used by ${plural(users.length, 'contract')}`}
          </span>
        </span>
        <span className="cluster">
          {summary && <button className="link-btn" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide selectors' : 'Selectors'}</button>}
          <button className="btn btn-sm" onClick={onEdit}>Edit</button>
          {confirming ? (
            <>
              <button className="btn btn-sm btn-danger" onClick={() => commitRemoveAbi(record.id)}>
                {users.length ? `Confirm delete (and ${plural(users.length, 'alias')})` : 'Confirm delete'}
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)}>Keep</button>
            </>
          ) : <button className="btn btn-ghost btn-sm" onClick={() => setConfirming(true)}>Delete</button>}
        </span>
      </div>
      {record.error
        ? <div className="field-error">This ABI cannot be used: {record.error}. Edit it to fix, or delete it.</div>
        : summary && <div className="subtle">{plural(summary.functions.length, 'function')} · {plural(summary.events.length, 'event')} · {plural(summary.errors.length, 'error')}</div>}
      {open && summary && <SelectorTable summary={summary} />}
    </li>
  )
}

/** One contract and the ABI it is aliased to; the ABI can be changed in place. */
function AliasRow({ binding, abis }: { binding: Binding; abis: AbiRecord[] }) {
  const chain = V4_BY_ID.get(binding.chainId)
  const known = abis.some((r) => r.id === binding.abiId)
  return (
    <li className="tx-item">
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="cluster">
          <span className="tag">{chainName(binding.chainId)}</span>
          <NamedAddress address={binding.address} chainId={binding.chainId} explorer={chain?.chain.blockExplorers?.default.url} />
        </span>
        <span className="cluster">
          <span className="subtle">uses</span>
          <select
            className="input" style={{ width: 'auto', maxWidth: 260 }} aria-label={`ABI for ${shortHex(lowerAddress(binding.address), 8, 6)}`}
            value={known ? binding.abiId : ''} onChange={(e) => commitBind(binding.chainId, binding.address, e.target.value)}
          >
            {!known && <option value="" disabled>ABI missing</option>}
            {abis.map((r) => <option key={r.id} value={r.id} disabled={!r.abi}>{r.name}{r.abi ? '' : ' (cannot be used)'}</option>)}
          </select>
          <button className="btn btn-ghost btn-sm" onClick={() => commitBind(binding.chainId, binding.address)}>Remove alias</button>
        </span>
      </div>
      {!known && <div className="field-error">The ABI this contract used was deleted. Choose another, or remove the alias.</div>}
    </li>
  )
}

/**
 * Manage the ABIs saved in this browser. ABIs live on their own, with a name; a contract (network +
 * address) uses one by being aliased to it, picked from the list or added and aliased in one step.
 */
export function AbiLibrary({ chainId }: { chainId: number }) {
  const version = useAbiStoreVersion()
  const abis = useMemo(() => listAbis(), [version])
  const bindings = useMemo(() => listBindings(), [version])
  const summaries = useMemo(() => new Map(abis.map((r) => [r.id, r.abi ? describeAbi(r.abi) : undefined])), [abis])
  const usersOf = useMemo(() => {
    const m = new Map<string, Binding[]>()
    for (const b of bindings) m.set(b.abiId, [...(m.get(b.abiId) ?? []), b])
    return m
  }, [bindings])

  const [query, setQuery] = useState('')
  const syncError = useSheetError()
  const [scope, setScope] = useState<'all' | 'chain'>('all')
  const [editingId, setEditingId] = useState<string>()
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [storage, setStorage] = useState<SheetScope>('local')
  const [saved, setSaved] = useState<string>()
  const [assigned, setAssigned] = useState<string>()
  const [assignKey, setAssignKey] = useState(0)
  const formRef = useRef<HTMLFormElement>(null)

  const nameTrimmed = name.trim()
  const taken = nameTrimmed ? abiNameTaken(nameTrimmed, editingId) : false
  const parsed = parseAbiText(text)
  const canSave = Boolean(parsed.abi && nameTrimmed && !taken)

  const matchesAbi = (r: AbiRecord) => matchesQuery(query, r.name, summaries.get(r.id))
  const shownAbis = abis.filter(matchesAbi)
  const shownBindings = bindings.filter((b) => {
    if (scope === 'chain' && b.chainId !== chainId) return false
    const abi = abis.find((r) => r.id === b.abiId)
    return matchesQuery(query, b.address, summaries.get(b.abiId)) || Boolean(abi && matchesAbi(abi))
  })

  const reset = () => { setEditingId(undefined); setName(''); setText(''); setStorage('local') }
  const save = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!canSave || !parsed.abi) return
    if (!(await commitAbiRecord({ id: editingId, name: nameTrimmed, abi: parsed.abi, scope: storage }))) return
    setSaved(`Saved "${nameTrimmed}". It decodes by selector everywhere; assign it to contracts below to use it for their addresses.`)
    reset()
  }
  const edit = (r: AbiRecord) => {
    setEditingId(r.id)
    setName(r.name)
    setText(r.abiText)
    setStorage(r.scope)
    setSaved(undefined)
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const list = (children: ReactNode[], empty: string) =>
    children.length === 0 ? <p className="muted" style={{ margin: 0 }}>{empty}</p> : <ul className="tx-list">{children}</ul>

  return (
    <>
      <div className="tx-page-head">
        <h1>ABI library</h1>
        <span className="tag">{plural(abis.length, 'ABI')} · {plural(bindings.length, 'contract')}</span>
      </div>
      {syncError && <div className="notice notice-danger" role="alert">Not synced with the shared sheet: {syncError} Changes made here may not reach other clients until it answers.</div>}
      <section className="card">
        <p className="muted" style={{ margin: 0 }}>
          {sheetEnabled ? 'Shared: every ABI and alias is saved to the shared Google Sheet and reaches the other clients within about a minute.' : 'Kept in this browser only.'} An ABI is always saved on its own, with a name. A contract uses an ABI by being aliased to it: pick one you added, or add a new one and alias it in one step. The aliased ABI is used for that address instead of any explorer ABI. Every ABI here is also matched by selector, so it decodes other contracts with the same interface and the calls nested inside <span className="mono">bytes</span> arguments (for example the payloads of <span className="mono">makeCalls</span> or a multicall).
        </p>
        <div className="field" style={{ marginTop: 'var(--space-3)' }}>
          <label className="sr-only" htmlFor="abi-search">Search ABIs and contracts</label>
          <input id="abi-search" className="input" type="search" placeholder="Search by ABI name, contract address, function or event name, or selector (0xa9059cbb)" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </section>

      <form className="card stack" onSubmit={save} ref={formRef} aria-labelledby="abi-form-title">
        <h2 className="card-title" id="abi-form-title">{editingId ? 'Edit ABI' : 'Add an ABI'}</h2>
        <div className="field">
          <label className="field-label" htmlFor="abi-name">Name</label>
          <input id="abi-name" className="input" autoComplete="off" placeholder="e.g. Bot interface" value={name} onChange={(e) => setName(e.target.value)} />
          {taken && <span className="field-error">An ABI with this name already exists.</span>}
        </div>
        <div className="field">
          <label className="field-label" htmlFor="abi-text">ABI (JSON array, or a Foundry/Hardhat artifact)</label>
          <textarea
            id="abi-text" className="input mono" rows={8} spellCheck={false} value={text}
            placeholder='[{"type":"function","name":"makeCalls","inputs":[{"name":"targets","type":"address[]"},{"name":"data","type":"bytes[]"}],"outputs":[],"stateMutability":"nonpayable"}]'
            onChange={(e) => setText(e.target.value)}
          />
          {parsed.error && <span className="field-error">{parsed.error}</span>}
        </div>
        <StorageSelect id="abi-storage" value={storage} onChange={setStorage} />
        <div className="cluster">
          <button className="btn btn-accent" type="submit" disabled={!canSave}>{editingId ? 'Save changes' : 'Save ABI'}</button>
          {(name || text || editingId) && <button className="btn btn-ghost" type="button" onClick={reset}>{editingId ? 'Cancel' : 'Clear'}</button>}
          {editingId && <span className="subtle">Contracts aliased to this ABI keep using it with the changes.</span>}
        </div>
        {saved && <div className="notice notice-success" role="status">{saved}</div>}
      </form>

      <section className="card" aria-labelledby="abi-list-title">
        <div className="card-head">
          <h2 className="card-title" id="abi-list-title">ABIs</h2>
        </div>
        {list(
          shownAbis.map((r) => <AbiEntry key={r.id} record={r} summary={summaries.get(r.id)} users={usersOf.get(r.id) ?? []} onEdit={() => edit(r)} />),
          abis.length === 0 ? 'No ABIs yet. Add one above.' : 'No ABI matches.',
        )}
      </section>

      <section className="card stack" aria-labelledby="alias-form-title">
        <h2 className="card-title" id="alias-form-title">Use an ABI for a contract</h2>
        <AbiAssignForm
          key={assignKey} defaultChainId={chainId} showCancel={false}
          onDone={(r) => { if (r) { setAssigned(`"${r.name}" is now used for ${lowerAddress(r.address)} on ${chainName(chainId)}.`); setAssignKey((k) => k + 1) } }}
        />
        {assigned && <div className="notice notice-success" role="status">{assigned}</div>}
      </section>

      <section className="card" aria-labelledby="alias-list-title">
        <div className="card-head">
          <h2 className="card-title" id="alias-list-title">Contracts</h2>
          <div className="segmented segmented-sm" role="group" aria-label="Networks">
            <button aria-pressed={scope === 'all'} onClick={() => setScope('all')}>All networks</button>
            <button aria-pressed={scope === 'chain'} onClick={() => setScope('chain')}>{chainName(chainId)}</button>
          </div>
        </div>
        {list(
          shownBindings.map((b) => <AliasRow key={`${b.chainId}:${b.address}`} binding={b} abis={abis} />),
          bindings.length === 0 ? 'No contract uses an ABI yet. Use the form above, or "+ Add ABI" next to a contract on a transaction page.' : 'No contract matches.',
        )}
      </section>
    </>
  )
}
