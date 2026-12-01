import type { ReactNode } from 'react'
import { useT } from '../lib/i18n'

/** The heading and one-line explanation at the top of a tool page. */
export function ToolIntro({ title, children }: { title: string; children: ReactNode }) {
  const tr = useT()
  return (
    <div className="intro">
      <h1>{tr(title)}</h1>
      <p className="muted">{children}</p>
    </div>
  )
}

/** A row of buttons that picks one of a few options, such as a tool's tab or how its input is read. */
export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string
  options: readonly { id: T; label: string }[]
  value: T
  onChange: (id: T) => void
}) {
  const tr = useT()
  return (
    <div className="segmented segmented-sm" role="group" aria-label={tr(label)} style={{ alignSelf: 'flex-start' }}>
      {options.map((o) => (
        <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{tr(o.label)}</button>
      ))}
    </div>
  )
}

/** The option of `options` named by `value`, or the first one: a tab read from the URL may be anything. */
export const optionOf = <T extends string>(options: readonly { id: T }[], value: string): T =>
  (options.find((o) => o.id === value) ?? options[0]).id
