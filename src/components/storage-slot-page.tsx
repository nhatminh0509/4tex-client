import { useEffect, useId, useMemo, useState } from 'react'
import { isAddress, type Address, type Hex } from 'viem'
import { usePublicClient } from 'wagmi'
import { messageOf } from '../lib/abi-encode'
import type { ToolQuery } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { arraySlot, ERC1967_SLOTS, erc7201Slot, mappingSlot, slotOf, slotValueViews, type MappingKey } from '../lib/storage-slot'
import { useToolInput } from '../lib/tool-input'
import { optionOf, Segmented, ToolIntro } from './tool-kit'
import { ValueRow } from './ui'

type Mode = 'slot' | 'mapping' | 'array' | 'erc1967' | 'erc7201'

const MODES: readonly { id: Mode; label: string }[] = [
  { id: 'slot', label: 'Slot' },
  { id: 'mapping', label: 'Mapping' },
  { id: 'array', label: 'Array' },
  { id: 'erc1967', label: 'ERC-1967' },
  { id: 'erc7201', label: 'EIP-7201' },
]

const DEFAULTS = { mode: 'mapping', base: '', keys: '', index: '', per: '1', proxy: 'implementation', id: '', contract: '' }

/** The mapping keys typed one per line as `<type> <value>`, such as `address 0x…`. */
function parseKeys(text: string): MappingKey[] {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((line, i) => {
    const space = line.search(/\s/)
    if (space < 0) throw new Error(`Key ${i + 1}: write the type, a space, then the value, such as address 0x….`)
    return { type: line.slice(0, space), value: line.slice(space + 1).trim() }
  })
}

/** The slot the form describes, or why it cannot be computed; undefined when the form is still empty. */
function slotFor(fields: typeof DEFAULTS, mode: Mode): { slot?: Hex; error?: string } {
  try {
    if (mode === 'erc1967') return { slot: (ERC1967_SLOTS.find((s) => s.id === fields.proxy) ?? ERC1967_SLOTS[0]).slot }
    if (mode === 'erc7201') return fields.id.trim() ? { slot: erc7201Slot(fields.id.trim()) } : {}
    if (!fields.base.trim()) return {}
    if (mode === 'slot') return { slot: slotOf(fields.base) }
    if (mode === 'array') return fields.index.trim() ? { slot: arraySlot(fields.base, fields.index, fields.per) } : {}
    const keys = parseKeys(fields.keys)
    return keys.length ? { slot: mappingSlot(fields.base, keys) } : {}
  } catch (e) {
    return { error: messageOf(e) }
  }
}

/** Computes storage slots (mappings, arrays, ERC-1967, EIP-7201) and reads a slot of a contract on the selected network. */
export function StorageSlotPage({ chainId, query }: { chainId: number; query?: ToolQuery }) {
  const tr = useT()
  const uid = useId()
  const client = usePublicClient({ chainId })
  const { fields, set } = useToolInput('storage-slot', query, DEFAULTS)
  const mode = optionOf(MODES, fields.mode)
  const { slot, error } = useMemo(() => slotFor(fields, mode), [fields, mode])
  const [read, setRead] = useState<{ value?: Hex; error?: string; loading?: boolean }>({})
  const contract = fields.contract.trim()
  const contractOk = isAddress(contract, { strict: false })

  // A value read belongs to one slot, contract and network.
  useEffect(() => setRead({}), [slot, contract, chainId])

  const readSlot = async () => {
    if (!client || !slot || !contractOk) return
    setRead({ loading: true })
    try {
      const value = await client.getStorageAt({ address: contract as Address, slot })
      setRead({ value: value ?? '0x0' })
    } catch (e) {
      setRead({ error: messageOf(e) })
    }
  }

  const views = read.value ? slotValueViews(read.value) : undefined

  return (
    <>
      <ToolIntro title="Storage slot">{tr('Compute where a variable is stored: a mapping entry, an array element, an ERC-1967 proxy slot or an EIP-7201 namespace. Then read that slot of a contract on the selected network.')}</ToolIntro>
      <Segmented label="Kind of slot" options={MODES} value={mode} onChange={(id) => set('mode', id)} />

      <section className="card card-raised stack" aria-label={tr('Slot')}>
        {(mode === 'slot' || mode === 'mapping' || mode === 'array') && (
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-base`}>{mode === 'slot' ? tr('Slot') : tr('Slot of the declaration')}</label>
            <input id={`${uid}-base`} className="input mono" spellCheck={false} autoComplete="off" value={fields.base} placeholder="0" onChange={(e) => set('base', e.target.value)} />
          </div>
        )}
        {mode === 'mapping' && (
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-keys`}>{tr('Keys, one per line, outermost first')}</label>
            <textarea id={`${uid}-keys`} className="input mono" rows={3} spellCheck={false} value={fields.keys} placeholder={'address 0x…\nuint256 1'} onChange={(e) => set('keys', e.target.value)} />
          </div>
        )}
        {mode === 'array' && (
          <div className="cluster">
            <div className="field" style={{ flex: '1 1 140px' }}>
              <label className="field-label" htmlFor={`${uid}-index`}>{tr('Index')}</label>
              <input id={`${uid}-index`} className="input mono" inputMode="numeric" value={fields.index} placeholder="0" onChange={(e) => set('index', e.target.value)} />
            </div>
            <div className="field" style={{ flex: '1 1 140px' }}>
              <label className="field-label" htmlFor={`${uid}-per`}>{tr('Slots per element')}</label>
              <input id={`${uid}-per`} className="input mono" inputMode="numeric" value={fields.per} onChange={(e) => set('per', e.target.value)} />
            </div>
          </div>
        )}
        {mode === 'erc1967' && <Segmented label="Proxy slot" options={ERC1967_SLOTS} value={optionOf(ERC1967_SLOTS, fields.proxy)} onChange={(id) => set('proxy', id)} />}
        {mode === 'erc7201' && (
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-id`}>{tr('Namespace id')}</label>
            <input id={`${uid}-id`} className="input mono" spellCheck={false} autoComplete="off" value={fields.id} placeholder="openzeppelin.storage.ERC20" onChange={(e) => set('id', e.target.value)} />
          </div>
        )}
        {error && <span className="field-error" role="alert">{tr(error)}</span>}
        {slot && <ValueRow label={tr('Storage slot')} value={slot} />}
      </section>

      {slot && (
        <section className="card card-raised stack" aria-label={tr('Read the slot')}>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-contract`}>{tr('Contract on the selected network')}</label>
            <input id={`${uid}-contract`} className="input mono" spellCheck={false} autoComplete="off" value={fields.contract} placeholder="0x…" onChange={(e) => set('contract', e.target.value)} />
          </div>
          <button type="button" className="btn btn-primary" style={{ alignSelf: 'flex-start' }} disabled={!contractOk || read.loading} onClick={readSlot}>
            {read.loading ? tr('Reading') : tr('Read slot')}
          </button>
          {read.error && <span className="field-error" role="alert">{read.error}</span>}
          {views && (
            <>
              <ValueRow label="bytes32" value={views.hex} />
              <ValueRow label="uint256" value={views.uint} />
              {views.address && <ValueRow label="address" value={views.address} />}
            </>
          )}
        </section>
      )}
    </>
  )
}
