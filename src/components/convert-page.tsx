import { useId, useState, type CSSProperties } from 'react'
import { DOMAINS, convertValue, domainOf, matchesUnit, unitById, type Domain } from '../lib/convert-units'
import { Icon, useDismissable } from './ui'

/** The size of the value and unit boxes: taller, with larger text. */
const BIG: CSSProperties = { height: 52, fontSize: 'var(--text-lg)' }

/**
 * A unit chooser: a button showing the unit, which opens a list of the given fields' units with a search box at its top.
 * Typing in the search narrows the list to the units whose symbol or name matches.
 */
function UnitPicker({ id, value, domains, onChange }: { id: string; value: string; domains: Domain[]; onChange: (unitId: string) => void }) {
  const menu = useDismissable<HTMLDivElement>()
  const [search, setSearch] = useState('')
  const current = unitById(value)
  const groups = domains
    .map((d) => ({ domain: d, units: d.units.filter((u) => matchesUnit(u, search)) }))
    .filter((g) => g.units.length > 0)

  return (
    <div className="popover-anchor" ref={menu.ref} style={{ width: '100%' }}>
      <button
        type="button" id={id} className="input" aria-haspopup="listbox" aria-expanded={menu.open}
        style={{ ...BIG, width: '100%', textAlign: 'left' }}
        onClick={() => { setSearch(''); menu.setOpen(!menu.open) }}
      >
        {current ? `${current.id} · ${current.name}` : 'Pick a unit'}
      </button>
      {menu.open && (
        <div className="popover" role="listbox" aria-label="Units" style={{ width: 'min(320px, calc(100vw - 48px))' }}>
          <input
            type="search" className="input" autoFocus spellCheck={false} autoComplete="off" value={search}
            placeholder="Search units" aria-label="Search units" onChange={(e) => setSearch(e.target.value)}
          />
          <div style={{ maxHeight: 320, overflowY: 'auto' }}>
            {groups.map((g) => (
              <div key={g.domain.id} role="group" aria-label={g.domain.name}>
                <div className="subtle" style={{ padding: 'var(--space-2) var(--space-1) var(--space-1)' }}>{g.domain.name}</div>
                {g.units.map((u) => (
                  <button
                    key={u.id} type="button" role="option" aria-selected={u.id === value}
                    className={`btn btn-sm ${u.id === value ? 'btn-soft' : 'btn-ghost'}`}
                    style={{ width: '100%', justifyContent: 'flex-start' }}
                    onClick={() => { onChange(u.id); menu.setOpen(false) }}
                  >{u.id} · {u.name}</button>
                ))}
              </div>
            ))}
            {groups.length === 0 && <span className="muted" style={{ padding: 'var(--space-2)' }}>No unit matches.</span>}
          </div>
        </div>
      )}
    </div>
  )
}

/** Converts between any two units. The unit in the second box is chosen among the units of the first one's field. */
export function ConvertPage() {
  const uid = useId()
  const [text, setText] = useState('1')
  const [source, setSource] = useState<'a' | 'b'>('a')
  const [unitA, setUnitA] = useState('GB')
  const [unitB, setUnitB] = useState('GiB')

  const valueA = source === 'a' ? text : convertValue(text, unitB, unitA) ?? ''
  const valueB = source === 'b' ? text : convertValue(text, unitA, unitB) ?? ''
  const fieldA = domainOf(unitA)

  // Choosing a unit in the first box moves the second box to that unit's field, when the second unit is in another one.
  const chooseA = (id: string) => {
    setUnitA(id)
    if (domainOf(id) !== domainOf(unitB)) setUnitB(domainOf(id)?.units[0].id ?? unitB)
  }

  // Swaps the two units, and keeps the value that was in the second box in the first one.
  const swap = () => {
    setText(valueB)
    setSource('a')
    setUnitA(unitB)
    setUnitB(unitA)
  }

  return (
    <>
      <div className="intro">
        <h1>Convert</h1>
        <p className="muted">Type a value in either box. Pick the first unit from any field, and the second among the units of the same field.</p>
      </div>

      <section className="stack" aria-label="Convert">
        <div className="cluster" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: '1 1 220px', minWidth: 0 }}>
            <label className="field-label" htmlFor={`${uid}-value-a`}>Value</label>
            <input
              id={`${uid}-value-a`} className="input mono" spellCheck={false} autoComplete="off" value={valueA} style={BIG}
              onFocus={() => { if (source !== 'a') { setText(valueA); setSource('a') } }}
              onChange={(e) => { setText(e.target.value); setSource('a') }}
              aria-invalid={source === 'a' && text.trim() !== '' && convertValue(text, unitA, unitA) === undefined}
            />
          </div>
          <div className="field" style={{ flex: '1 1 200px', minWidth: 0 }}>
            <span className="field-label">Unit</span>
            <UnitPicker id={`${uid}-unit-a`} value={unitA} domains={DOMAINS} onChange={chooseA} />
          </div>
        </div>

        <div className="cluster" style={{ justifyContent: 'center' }}>
          <button type="button" className="btn btn-outline btn-sm" aria-label="Swap units" title="Swap the two units" onClick={swap}>
            <span style={{ display: 'inline-flex', transform: 'rotate(90deg)' }}><Icon.swap /></span>
          </button>
        </div>

        <div className="cluster" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: '1 1 220px', minWidth: 0 }}>
            <label className="field-label" htmlFor={`${uid}-value-b`}>Value</label>
            <input
              id={`${uid}-value-b`} className="input mono" spellCheck={false} autoComplete="off" value={valueB} style={BIG}
              onFocus={() => { if (source !== 'b') { setText(valueB); setSource('b') } }}
              onChange={(e) => { setText(e.target.value); setSource('b') }}
            />
          </div>
          <div className="field" style={{ flex: '1 1 200px', minWidth: 0 }}>
            <span className="field-label">Unit</span>
            <UnitPicker id={`${uid}-unit-b`} value={unitB} domains={fieldA ? [fieldA] : []} onChange={setUnitB} />
          </div>
        </div>
        {!unitById(unitA) && <span className="field-error">Pick a unit.</span>}
      </section>
    </>
  )
}
