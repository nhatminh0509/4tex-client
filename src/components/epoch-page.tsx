import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { momentOfInput, momentOfTimestamp, relativeTo, type EpochMoment } from '../lib/epoch'
import { navigate, routeHref } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { ValueRow } from './ui'

/** The moment in the forms the page shows; `now`, when given, adds how far the moment is from it. */
function Moment({ moment, now }: { moment: EpochMoment; now?: number }) {
  const tr = useT()
  return (
    <>
      <ValueRow label={tr('Seconds')} value={String(moment.seconds)} />
      <ValueRow label={tr('Milliseconds')} value={String(moment.millis)} />
      <ValueRow label="UTC" value={moment.utc} />
      <ValueRow label={tr('Local')} value={moment.local} />
      {now !== undefined && <ValueRow label={tr('Relative')} value={relativeTo(moment, now)} />}
    </>
  )
}

/** Unix epoch time: the current moment, and one input that takes either a timestamp or a date. */
export function EpochPage({ routeInput }: { routeInput?: string }) {
  const tr = useT()
  const uid = useId()
  const [now, setNow] = useState(() => Date.now())
  const [input, setInput] = useState(routeInput ?? '')
  const current = useMemo(() => momentOfTimestamp(String(Math.floor(now / 1000))), [now])
  const moment = useMemo(() => (input.trim() ? momentOfInput(input) : undefined), [input])

  // The input is kept in the URL so a conversion can be reopened or shared. Typing writes the URL; a route with other
  // input is read in. The last href either side handled stops the two from looping.
  const href = routeHref({ view: 'epoch', input: input || undefined })
  const syncedHref = useRef(href)
  useEffect(() => {
    if (href === syncedHref.current) return
    syncedHref.current = href
    navigate({ view: 'epoch', input: input || undefined }, { replace: true })
  }, [href, input])
  useEffect(() => {
    const next = routeHref({ view: 'epoch', input: routeInput || undefined })
    if (next === syncedHref.current) return
    syncedHref.current = next
    setInput(routeInput ?? '')
  }, [routeInput])

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])

  return (
    <>
      <div className="intro">
        <h1>{tr('Epoch')}</h1>
        <p className="muted">{tr('Enter a Unix timestamp or a date. A number of 1e11 or more is read as milliseconds.')}</p>
      </div>

      <section className="card card-raised stack" aria-label={tr('Current time')}>
        <span className="field-label">{tr('Now')}</span>
        {current && <Moment moment={current} />}
      </section>

      <section className="card card-raised stack" aria-label={tr('Convert')}>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-input`}>{tr('Timestamp or date')}</label>
          <input id={`${uid}-input`} className="input mono" spellCheck={false} autoComplete="off" value={input} placeholder="1700000000 or 2023-11-14T22:13:20Z" onChange={(e) => setInput(e.target.value)} aria-invalid={Boolean(input.trim() && !moment)} />
          {input.trim() && !moment && <span className="field-error">{tr('Not a timestamp or a date. Try 1700000000 or 2023-11-14T22:13:20Z.')}</span>}
        </div>
        {moment && <Moment moment={moment} now={now} />}
      </section>
    </>
  )
}
