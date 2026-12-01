import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { navigate, routeHref, type InputToolView, type ToolQuery } from './hash-route'

/** The fields that differ from their defaults: what a utility tool keeps in its URL. */
export function changedFields(fields: Readonly<Record<string, string>>, defaults: Readonly<Record<string, string>>): ToolQuery {
  return Object.fromEntries(Object.entries(fields).filter(([k, v]) => v !== (defaults[k] ?? '')))
}

/**
 * The input of a utility tool, kept in the URL so the tool can be reopened or shared. Typing writes the URL; a route
 * with other input (a link opened while the page is showing) is read in. The last href either side handled stops the
 * two from looping. `defaults` must be a constant: fields equal to their default are left out of the URL.
 */
export function useToolInput<K extends string>(view: InputToolView, query: ToolQuery | undefined, defaults: Readonly<Record<K, string>>) {
  const [fields, setFields] = useState<Record<K, string>>(() => ({ ...defaults, ...pick(query, defaults) }))
  const urlQuery = useMemo(() => changedFields(fields, defaults), [fields, defaults])
  const inputHref = routeHref({ view, query: urlQuery })
  const syncedHref = useRef(inputHref)

  useEffect(() => {
    if (inputHref === syncedHref.current) return
    syncedHref.current = inputHref
    navigate({ view, query: urlQuery }, { replace: true })
  }, [inputHref, urlQuery, view])

  useEffect(() => {
    const href = routeHref({ view, query })
    if (href === syncedHref.current) return
    syncedHref.current = href
    setFields({ ...defaults, ...pick(query, defaults) })
  }, [query, view, defaults])

  const set = useCallback((key: K, value: string) => setFields((prev) => ({ ...prev, [key]: value })), [])
  return { fields, set, setFields }
}

/** The values of `query` whose names are fields of the tool; other parameters are ignored. */
function pick<K extends string>(query: ToolQuery | undefined, defaults: Readonly<Record<K, string>>): Partial<Record<K, string>> {
  const out: Partial<Record<K, string>> = {}
  for (const key of Object.keys(defaults) as K[]) if (query?.[key] !== undefined) out[key] = query[key]
  return out
}
