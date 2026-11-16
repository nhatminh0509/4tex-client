import { useId, useMemo, useState } from 'react'
import { getAddress, isAddress, type Address } from 'viem'
import { V4_BY_ID, V4_CHAINS } from '../v4/chains'
import {
  abiNameTaken, boundAbiId, commitAbiRecord, commitBind, listAbis, parseAbiText, useAbiStoreVersion, useBoundAbi,
} from '../lib/abi-store'
import { describeAbi } from '../explorer/abi-summary'
import type { SheetScope } from '../lib/sheet-token'
import { lowerAddress } from '../lib/address-case'
import { StorageSelect } from './storage-select'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * Makes a contract use an ABI: pick one that was already added, or add a new one (name + JSON) and use it in
 * the same step. The contract is aliased to the ABI, so one ABI can serve many contracts and is never saved
 * "for" a contract. With `chainId` and `address` the contract is fixed; without them the form asks for it.
 */
export function AbiAssignForm({ chainId: fixedChain, address: fixedAddress, defaultChainId, onDone, showCancel, autoFocus = false }: {
  chainId?: number
  address?: Address
  /** The network preselected when the contract is not fixed. */
  defaultChainId?: number
  /** Called after assigning or removing the alias, and on Cancel (the form is then closed by the caller). */
  onDone?: (result?: { name: string; address: Address }) => void
  /** Whether to offer Cancel (default: when `onDone` is given, which is how the caller closes the form). */
  showCancel?: boolean
  autoFocus?: boolean
}) {
  const uid = useId()
  const version = useAbiStoreVersion()
  const usable = useMemo(() => listAbis().filter((r) => r.abi), [version])
  const summaries = useMemo(() => new Map(usable.map((r) => [r.id, describeAbi(r.abi!)])), [usable])

  const [chain, setChain] = useState(defaultChainId ?? V4_CHAINS[0].chain.id)
  const [addressText, setAddressText] = useState('')
  const [mode, setMode] = useState<'existing' | 'new'>(usable.length ? 'existing' : 'new')
  const [picked, setPicked] = useState('')
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [storage, setStorage] = useState<SheetScope>('local')

  const chainId = fixedChain ?? chain
  const addressRaw = (fixedAddress ?? addressText).trim()
  const addressValid = isAddress(addressRaw, { strict: false })
  const address = addressValid ? getAddress(addressRaw.toLowerCase()) : undefined
  const currentId = address ? boundAbiId(chainId, address) : undefined
  const selected = usable.some((r) => r.id === picked) ? picked : usable.some((r) => r.id === currentId) ? currentId! : usable[0]?.id
  const parsed = parseAbiText(text)
  const nameTrimmed = name.trim()
  const taken = nameTrimmed ? abiNameTaken(nameTrimmed) : false

  const canAssign = mode === 'existing'
    ? Boolean(address && selected && selected !== currentId)
    : Boolean(address && parsed.abi && nameTrimmed && !taken)

  const finish = (assigned?: string) => {
    if (address && assigned) onDone?.({ name: assigned, address })
    else onDone?.()
  }
  const assign = async () => {
    if (!address) return
    if (mode === 'existing') {
      if (!selected || !(await commitBind(chainId, address, selected))) return
      finish(usable.find((r) => r.id === selected)?.name)
    } else {
      if (!parsed.abi) return
      if (!(await commitAbiRecord({ name: nameTrimmed, abi: parsed.abi, scope: storage, alias: { chainId, address } }))) return
      finish(nameTrimmed)
    }
  }

  const sum = selected ? summaries.get(selected) : undefined
  return (
    <div className="field abi-input">
      {fixedChain === undefined || fixedAddress === undefined ? (
        <div className="grid-2">
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-chain`}>Network</label>
            <select id={`${uid}-chain`} className="input" value={chainId} onChange={(e) => setChain(Number(e.target.value))}>
              {V4_CHAINS.map(({ chain: c }) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-address`}>Contract address</label>
            <input
              id={`${uid}-address`} className="input mono" spellCheck={false} autoComplete="off" placeholder="0x…" autoFocus={autoFocus}
              value={addressText} onChange={(e) => setAddressText(e.target.value)} aria-invalid={Boolean(addressRaw) && !addressValid}
            />
            {addressRaw && !addressValid && <span className="field-error">Not a valid address.</span>}
          </div>
        </div>
      ) : (
        <span className="subtle">
          {V4_BY_ID.get(chainId)?.chain.name ?? `Chain ${chainId}`} · <span className="mono break">{lowerAddress(fixedAddress)}</span>
        </span>
      )}

      <div className="segmented segmented-sm" role="group" aria-label="ABI source" style={{ alignSelf: 'flex-start' }}>
        <button type="button" aria-pressed={mode === 'existing'} onClick={() => setMode('existing')} disabled={usable.length === 0}>Use an ABI I added</button>
        <button type="button" aria-pressed={mode === 'new'} onClick={() => setMode('new')}>Add a new ABI</button>
      </div>

      {mode === 'existing' ? (
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-abi`}>ABI</label>
          <select id={`${uid}-abi`} className="input" value={selected ?? ''} onChange={(e) => setPicked(e.target.value)} autoFocus={autoFocus && fixedChain !== undefined}>
            {usable.map((r) => <option key={r.id} value={r.id}>{r.name}{r.id === currentId ? ' (current)' : ''}</option>)}
          </select>
          {sum && <span className="subtle">{plural(sum.functions.length, 'function')} · {plural(sum.events.length, 'event')} · {plural(sum.errors.length, 'error')}</span>}
        </div>
      ) : (
        <>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-name`}>Name for this ABI</label>
            <input id={`${uid}-name`} className="input" autoComplete="off" placeholder="e.g. Bot interface" value={name} onChange={(e) => setName(e.target.value)} autoFocus={autoFocus && fixedChain !== undefined} />
            {taken && <span className="field-error">An ABI with this name already exists. Pick a different name, or use the existing one.</span>}
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-text`}>ABI (JSON array, or a Foundry/Hardhat artifact)</label>
            <textarea
              id={`${uid}-text`} className="input mono" rows={6} spellCheck={false} value={text}
              placeholder='[{"type":"function","name":"foo","inputs":[],"outputs":[],"stateMutability":"nonpayable"}]'
              onChange={(e) => setText(e.target.value)}
            />
            {parsed.error && <span className="field-error">{parsed.error}</span>}
          </div>
        </>
      )}

      {mode === 'new' && <StorageSelect id={`${uid}-storage`} value={storage} onChange={setStorage} />}
      <div className="cluster">
        <button type="button" className="btn btn-soft btn-sm" disabled={!canAssign} onClick={assign}>
          {mode === 'new' ? 'Save ABI and use it' : currentId ? 'Change ABI' : 'Use this ABI'}
        </button>
        {currentId && address && (
          <button type="button" className="btn btn-sm" onClick={async () => { if (await commitBind(chainId, address)) finish() }}>Remove alias</button>
        )}
        {(showCancel ?? Boolean(onDone)) && <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDone?.()}>Cancel</button>}
      </div>
    </div>
  )
}

/**
 * The ABI a contract uses, with a button to choose another or add one. Shown next to a contract on the
 * transaction page and under the swap form's hook.
 */
export function AbiInput({ chainId, address, missing = false }: { chainId: number; address: Address; missing?: boolean }) {
  const [open, setOpen] = useState(false)
  const bound = useBoundAbi(chainId, address)
  if (open) return <AbiAssignForm chainId={chainId} address={address} onDone={() => setOpen(false)} autoFocus />
  return (
    <span className="cluster">
      {bound && <span className="subtle">ABI: <strong>{bound.name}</strong>{bound.error ? ' (cannot be used)' : ''}</span>}
      <button
        className={missing && !bound ? 'btn btn-soft btn-sm add-abi' : 'link-btn'}
        onClick={() => setOpen(true)}
        style={{ alignSelf: 'flex-start' }}
      >
        {bound ? 'Change' : missing ? '+ Add ABI' : 'Use an ABI'}
      </button>
    </span>
  )
}
