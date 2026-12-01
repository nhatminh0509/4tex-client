import { useMemo, useRef, useState, type ReactNode } from 'react'
import { V4_BY_ID } from '../v4/chains'
import { sheetEnabled, useSheetError } from '../lib/address-book-sheet'
import {
  abiNameTaken, commitAbiRecord, commitBind, commitRemoveAbi, listAbis, listBindings, parseAbiText, useAbiStoreVersion,
  type AbiRecord, type Binding,
} from '../lib/abi-store'
import type { SheetScope } from '../lib/sheet-token'
import { plural, t, useT } from '../lib/i18n'
import { StorageSelect, storageLabel } from './storage-select'
import { describeAbi, matchesQuery, type AbiSummary } from '../explorer/abi-summary'
import { AbiAssignForm } from './abi-assign'
import { NamedAddress } from './tx-view/value-view'
import { shortHex } from './ui'
import { lowerAddress } from '../lib/address-case'
import { getAddressTag, useAddressBookVersion } from '../lib/address-book'
import { nameLabel, readName, useNamesVersion } from '../explorer/contract-names'
import { builtinName } from '../explorer/builtin-abis'

const chainName = (id: number) => V4_BY_ID.get(id)?.chain.name ?? t('Chain {id}', { id })

function SelectorTable({ summary }: { summary: AbiSummary }) {
  const tr = useT()
  const rows = [
    ...summary.functions.map((e) => ({ kind: 'function', ...e })),
    ...summary.events.map((e) => ({ kind: 'event', ...e })),
    ...summary.errors.map((e) => ({ kind: 'error', ...e })),
  ]
  return (
    <div className="table-wrap">
      <table className="decoded-table">
        <thead><tr><th>{tr('Kind')}</th><th>{tr('Signature')}</th><th>{tr('Selector')}</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="subtle">{tr(r.kind)}</td>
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
  const tr = useT()
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  return (
    <li className="tx-item">
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="cluster">
          <strong>{record.name}</strong>
          <span className="tag">{storageLabel(record.scope)}</span>
          <span className="tag" title={users.map((u) => `${chainName(u.chainId)} ${lowerAddress(u.address)}`).join('\n') || tr('No contract uses it; it still decodes by selector')}>
            {users.length === 0 ? tr('No contracts') : tr('Used by {contracts}', { contracts: plural(users.length, '{count} contract', '{count} contracts') })}
          </span>
        </span>
        <span className="cluster">
          {summary && <button className="link-btn" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? tr('Hide selectors') : tr('Selectors')}</button>}
          <button className="btn btn-sm" onClick={onEdit}>{tr('Edit')}</button>
          {confirming ? (
            <>
              <button className="btn btn-sm btn-danger" onClick={() => commitRemoveAbi(record.id)}>
                {users.length ? tr('Confirm delete (and {aliases})', { aliases: plural(users.length, '{count} alias', '{count} aliases') }) : tr('Confirm delete')}
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirming(false)}>{tr('Keep')}</button>
            </>
          ) : <button className="btn btn-ghost btn-sm" onClick={() => setConfirming(true)}>{tr('Delete')}</button>}
        </span>
      </div>
      {record.error
        ? <div className="field-error">{tr('This ABI cannot be used: {error}. Edit it to fix, or delete it.', { error: record.error })}</div>
        : summary && <div className="subtle">{plural(summary.functions.length, '{count} function', '{count} functions')} · {plural(summary.events.length, '{count} event', '{count} events')} · {plural(summary.errors.length, '{count} error', '{count} errors')}</div>}
      {open && summary && <SelectorTable summary={summary} />}
    </li>
  )
}

/** One contract and the ABI it is aliased to; the ABI can be changed in place. */
function AliasRow({ binding, abis }: { binding: Binding; abis: AbiRecord[] }) {
  const tr = useT()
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
          <span className="subtle">{tr('uses')}</span>
          <select
            className="input" style={{ width: 'auto', maxWidth: 260 }} aria-label={tr('ABI for {address}', { address: shortHex(lowerAddress(binding.address), 8, 6) })}
            value={known ? binding.abiId : ''} onChange={(e) => commitBind(binding.chainId, binding.address, e.target.value)}
          >
            {!known && <option value="" disabled>{tr('ABI missing')}</option>}
            {abis.map((r) => <option key={r.id} value={r.id} disabled={!r.abi}>{r.name}{r.abi ? '' : ` ${tr('(cannot be used)')}`}</option>)}
          </select>
          <button className="btn btn-ghost btn-sm" onClick={() => commitBind(binding.chainId, binding.address)}>{tr('Remove alias')}</button>
        </span>
      </div>
      {!known && <div className="field-error">{tr('The ABI this contract used was deleted. Choose another, or remove the alias.')}</div>}
    </li>
  )
}

/**
 * Manage the ABIs saved in this browser. ABIs live on their own, with a name; a contract (network +
 * address) uses one by being aliased to it, picked from the list or added and aliased in one step.
 */
export function AbiLibrary({ chainId }: { chainId: number }) {
  const tr = useT()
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
  const [contractQuery, setContractQuery] = useState('')
  // Re-filter the contracts when a label or a learned contract name changes.
  useAddressBookVersion()
  useNamesVersion()
  const [editingId, setEditingId] = useState<string>()
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [storage, setStorage] = useState<SheetScope>('local')
  const [saved, setSaved] = useState<string>()
  const [assigned, setAssigned] = useState<string>()
  const [assignKey, setAssignKey] = useState(0)
  const [saving, setSaving] = useState(false)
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
    if (!matchesContract(b, abi)) return false
    return matchesQuery(query, b.address, summaries.get(b.abiId)) || Boolean(abi && matchesAbi(abi))
  })

  // The contracts search matches what each row shows: its label or known name, address, network and ABI name.
  function matchesContract(b: Binding, abi: AbiRecord | undefined) {
    const q = contractQuery.trim().toLowerCase()
    if (!q) return true
    const texts = [
      b.address, chainName(b.chainId), abi?.name,
      getAddressTag(b.address, b.chainId)?.label,
      builtinName(b.chainId, b.address), nameLabel(readName(b.chainId, b.address)),
    ]
    return texts.some((s) => s?.toLowerCase().includes(q))
  }

  const reset = () => { setEditingId(undefined); setName(''); setText(''); setStorage('local') }
  const save = async (ev: React.FormEvent) => {
    ev.preventDefault()
    if (!canSave || !parsed.abi) return
    // A shared ABI waits for the sheet, so the form shows that it is saving until the sheet answers.
    setSaving(true)
    try {
      if (!(await commitAbiRecord({ id: editingId, name: nameTrimmed, abi: parsed.abi, scope: storage }))) return
      setSaved(tr('Saved "{name}". It decodes by selector everywhere; assign it to contracts below to use it for their addresses.', { name: nameTrimmed }))
      reset()
    } finally {
      setSaving(false)
    }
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
        <h1>{tr('ABI library')}</h1>
        <span className="tag">{plural(abis.length, '{count} ABI', '{count} ABIs')} · {plural(bindings.length, '{count} contract', '{count} contracts')}</span>
      </div>
      {syncError && <div className="notice notice-danger" role="alert">{tr('Not synced with the shared sheet: {error} Changes made here may not reach other clients until it answers.', { error: syncError })}</div>}
      <section className="card">
        <p className="muted" style={{ margin: 0 }}>
          {sheetEnabled ? tr('Shared: every ABI and alias is saved to the shared Google Sheet and reaches the other clients within about a minute.') : tr('Kept in this browser only.')} {tr('An ABI is always saved on its own, with a name. A contract uses an ABI by being aliased to it: pick one you added, or add a new one and alias it in one step. The aliased ABI is used for that address instead of any explorer ABI. Every ABI here is also matched by selector, so it decodes other contracts with the same interface and the calls nested inside')} <span className="mono">bytes</span> {tr('arguments (for example the payloads of')} <span className="mono">makeCalls</span> {tr('or a multicall).')}
        </p>
        <div className="field" style={{ marginTop: 'var(--space-3)' }}>
          <label className="sr-only" htmlFor="abi-search">{tr('Search ABIs and contracts')}</label>
          <input id="abi-search" className="input" type="search" placeholder={tr('Search by ABI name, contract address, function or event name, or selector (0xa9059cbb)')} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </section>

      <form className="card stack" onSubmit={save} ref={formRef} aria-labelledby="abi-form-title" aria-busy={saving}>
        <h2 className="card-title" id="abi-form-title">{editingId ? tr('Edit ABI') : tr('Add an ABI')}</h2>
        <div className="field">
          <label className="field-label" htmlFor="abi-name">{tr('Name')}</label>
          <input id="abi-name" className="input" autoComplete="off" placeholder={tr('e.g. Bot interface')} value={name} onChange={(e) => setName(e.target.value)} />
          {taken && <span className="field-error">{tr('An ABI with this name already exists.')}</span>}
        </div>
        <div className="field">
          <label className="field-label" htmlFor="abi-text">{tr('ABI (JSON array, or a Foundry/Hardhat artifact)')}</label>
          <textarea
            id="abi-text" className="input mono" rows={8} spellCheck={false} value={text}
            placeholder='[{"type":"function","name":"makeCalls","inputs":[{"name":"targets","type":"address[]"},{"name":"data","type":"bytes[]"}],"outputs":[],"stateMutability":"nonpayable"}]'
            onChange={(e) => setText(e.target.value)}
          />
          {parsed.error && <span className="field-error">{parsed.error}</span>}
        </div>
        <StorageSelect id="abi-storage" value={storage} onChange={setStorage} />
        <div className="cluster">
          <button className="btn btn-accent" type="submit" disabled={!canSave || saving}>
            {saving ? <><span className="spinner" aria-hidden /> {tr('Saving…')}</> : editingId ? tr('Save changes') : tr('Save ABI')}
          </button>
          {(name || text || editingId) && <button className="btn btn-ghost" type="button" disabled={saving} onClick={reset}>{editingId ? tr('Cancel') : tr('Clear')}</button>}
          {editingId && <span className="subtle">{tr('Contracts aliased to this ABI keep using it with the changes.')}</span>}
        </div>
        {saved && <div className="notice notice-success" role="status">{saved}</div>}
      </form>

      <section className="card" aria-labelledby="abi-list-title">
        <div className="card-head">
          <h2 className="card-title" id="abi-list-title">ABIs</h2>
        </div>
        {list(
          shownAbis.map((r) => <AbiEntry key={r.id} record={r} summary={summaries.get(r.id)} users={usersOf.get(r.id) ?? []} onEdit={() => edit(r)} />),
          abis.length === 0 ? tr('No ABIs yet. Add one above.') : tr('No ABI matches.'),
        )}
      </section>

      <section className="card stack" aria-labelledby="alias-form-title">
        <h2 className="card-title" id="alias-form-title">{tr('Use an ABI for a contract')}</h2>
        <AbiAssignForm
          key={assignKey} defaultChainId={chainId} showCancel={false}
          onDone={(r) => { if (r) { setAssigned(tr('"{name}" is now used for {address} on {chain}.', { name: r.name, address: lowerAddress(r.address), chain: chainName(chainId) })); setAssignKey((k) => k + 1) } }}
        />
        {assigned && <div className="notice notice-success" role="status">{assigned}</div>}
      </section>

      <section className="card" aria-labelledby="alias-list-title">
        <div className="card-head">
          <h2 className="card-title" id="alias-list-title">{tr('Contracts')}</h2>
          <div className="segmented segmented-sm" role="group" aria-label={tr('Networks')}>
            <button aria-pressed={scope === 'all'} onClick={() => setScope('all')}>{tr('All networks')}</button>
            <button aria-pressed={scope === 'chain'} onClick={() => setScope('chain')}>{chainName(chainId)}</button>
          </div>
        </div>
        <div className="field" style={{ marginBottom: 'var(--space-3)' }}>
          <label className="sr-only" htmlFor="contract-search">{tr('Search contracts')}</label>
          <input id="contract-search" className="input" type="search" placeholder={tr('Search by contract name, address, network or ABI name')} value={contractQuery} onChange={(e) => setContractQuery(e.target.value)} />
        </div>
        {list(
          shownBindings.map((b) => <AliasRow key={`${b.chainId}:${b.address}`} binding={b} abis={abis} />),
          bindings.length === 0 ? tr('No contract uses an ABI yet. Use the form above, or "+ Add ABI" next to a contract on a transaction page.') : tr('No contract matches.'),
        )}
      </section>
    </>
  )
}
