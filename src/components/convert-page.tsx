import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { DOMAINS, convertValue, domainOf, matchesUnit, unitById, type Domain } from '../lib/convert-units'
import { navigate, routeHref, type ConvertQuery } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { CopyButton, Icon, useDismissable } from './ui'

/** The size of the value and unit boxes: taller, with larger text. */
const BIG: CSSProperties = { height: 52, fontSize: 'var(--text-lg)' }

/**
 * A unit chooser: a button showing the unit, which opens a list of the given fields' units with a search box at its top.
 * Typing in the search narrows the list to the units whose symbol or name matches.
 */
function UnitPicker({ id, value, domains, onChange }: { id: string; value: string; domains: Domain[]; onChange: (unitId: string) => void }) {
  const tr = useT()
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
        {current ? `${current.id} · ${current.name}` : tr('Pick a unit')}
      </button>
      {menu.open && (
        <div className="popover" role="listbox" aria-label={tr('Units')} style={{ width: 'min(320px, calc(100vw - 48px))' }}>
          <input
            type="search" className="input" autoFocus spellCheck={false} autoComplete="off" value={search}
            placeholder={tr('Search units')} aria-label={tr('Search units')} onChange={(e) => setSearch(e.target.value)}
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
            {groups.length === 0 && <span className="muted" style={{ padding: 'var(--space-2)' }}>{tr('No unit matches.')}</span>}
          </div>
        </div>
      )}
    </div>
  )
}

/** Converts between any two units. The unit in the second box is chosen among the units of the first one's field. */
/** A value as it is copied: without the commas that group its digits, ready to paste into code. */
const plain = (value: string) => value.replace(/,/g, '')

const DEFAULT_A = 'ether'
const DEFAULT_B = 'wei'

/** The converter's state from the URL: known units only, the second one in the first one's field. */
function stateOf(query?: ConvertQuery) {
  const unitA = query?.from && unitById(query.from) ? query.from : DEFAULT_A
  const fieldA = domainOf(unitA)
  const unitB = query?.to && unitById(query.to) && domainOf(query.to) === fieldA ? query.to
    : unitA === DEFAULT_A ? DEFAULT_B : (fieldA?.units.find((u) => u.id !== unitA)?.id ?? unitA)
  return { text: query?.value ?? '1', source: query?.in === 'b' ? 'b' as const : 'a' as const, unitA, unitB }
}

const queryOf = (s: ReturnType<typeof stateOf>): ConvertQuery =>
  ({ from: s.unitA, to: s.unitB, value: s.text || undefined, in: s.source === 'b' ? 'b' : undefined })

export function ConvertPage({ query }: { query?: ConvertQuery }) {
  const tr = useT()
  const uid = useId()
  const [initial] = useState(() => stateOf(query))
  const [text, setText] = useState(initial.text)
  const [source, setSource] = useState<'a' | 'b'>(initial.source)
  const [unitA, setUnitA] = useState(initial.unitA)
  const [unitB, setUnitB] = useState(initial.unitB)

  // The units and value are kept in the URL so a conversion can be reopened or shared. Changes write the URL; a
  // route with other values is read in. The last href either side handled stops the two from looping.
  const current = queryOf({ text, source, unitA, unitB })
  const href = routeHref({ view: 'convert', query: current })
  const syncedHref = useRef(routeHref({ view: 'convert', query }))
  useEffect(() => {
    if (href === syncedHref.current) return
    syncedHref.current = href
    navigate({ view: 'convert', query: current }, { replace: true })
  }, [href]) // `current` is what `href` is made of: a new href means a new `current`
  useEffect(() => {
    const next = routeHref({ view: 'convert', query })
    if (next === syncedHref.current) return
    syncedHref.current = next
    const s = stateOf(query)
    setText(s.text)
    setSource(s.source)
    setUnitA(s.unitA)
    setUnitB(s.unitB)
  }, [query])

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
        <h1>{tr('Convert')}</h1>
        <p className="muted">{tr('Type a value in either box. Pick the first unit from any field, and the second among the units of the same field.')}</p>
      </div>

      <section className="stack" aria-label={tr('Convert')}>
        <div className="cluster" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: '1 1 220px', minWidth: 0 }}>
            <label className="field-label" htmlFor={`${uid}-value-a`}>{tr('Value')}</label>
            <div className="input-copy">
              <input
                id={`${uid}-value-a`} className="input mono" spellCheck={false} autoComplete="off" value={valueA} style={BIG}
                onFocus={() => { if (source !== 'a') { setText(valueA); setSource('a') } }}
                onChange={(e) => { setText(e.target.value); setSource('a') }}
                aria-invalid={source === 'a' && text.trim() !== '' && convertValue(text, unitA, unitA) === undefined}
              />
              {valueA && <CopyButton value={plain(valueA)} label={tr('Copy value')} />}
            </div>
          </div>
          <div className="field" style={{ flex: '1 1 200px', minWidth: 0 }}>
            <span className="field-label">{tr('Unit')}</span>
            <UnitPicker id={`${uid}-unit-a`} value={unitA} domains={DOMAINS} onChange={chooseA} />
          </div>
        </div>

        <div className="cluster" style={{ justifyContent: 'center' }}>
          <button type="button" className="btn btn-outline btn-sm" aria-label={tr('Swap units')} title={tr('Swap the two units')} onClick={swap}>
            <span style={{ display: 'inline-flex', transform: 'rotate(90deg)' }}><Icon.swap /></span>
          </button>
        </div>

        <div className="cluster" style={{ alignItems: 'flex-end' }}>
          <div className="field" style={{ flex: '1 1 220px', minWidth: 0 }}>
            <label className="field-label" htmlFor={`${uid}-value-b`}>{tr('Value')}</label>
            <div className="input-copy">
              <input
                id={`${uid}-value-b`} className="input mono" spellCheck={false} autoComplete="off" value={valueB} style={BIG}
                onFocus={() => { if (source !== 'b') { setText(valueB); setSource('b') } }}
                onChange={(e) => { setText(e.target.value); setSource('b') }}
              />
              {valueB && <CopyButton value={plain(valueB)} label={tr('Copy value')} />}
            </div>
          </div>
          <div className="field" style={{ flex: '1 1 200px', minWidth: 0 }}>
            <span className="field-label">{tr('Unit')}</span>
            <UnitPicker id={`${uid}-unit-b`} value={unitB} domains={fieldA ? [fieldA] : []} onChange={setUnitB} />
          </div>
        </div>
        {!unitById(unitA) && <span className="field-error">{tr('Pick a unit.')}</span>}
      </section>
    </>
  )
}
