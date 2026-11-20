import type { Hex } from 'viem'
import { fetchJson } from './abi-sources'

/** Text signatures per selector (4-byte function/error selector or 32-byte event topic), lowercase keys. */
export type SignatureMap = Map<Hex, string[]>

type Fetch = (url: string, signal?: AbortSignal) => Promise<unknown>

/** A failed lookup is just "no answer" here, except a cancelled one, which must stop the caller. */
const tolerant = (fetch: Fetch): Fetch => (url, signal) => fetch(url, signal).catch((e) => {
  if (signal?.aborted) throw e
  return undefined
})

// The names found for a selector are kept in this browser too, so a later visit does not ask the databases again.
const STORAGE_KEY = '4tex:selector-names'

function loadSaved(): SignatureMap {
  try {
    const text = localStorage.getItem(STORAGE_KEY)
    return text ? new Map(Object.entries(JSON.parse(text) as Record<string, string[]>) as [Hex, string[]][]) : new Map()
  } catch {
    return new Map()
  }
}

function persist(map: SignatureMap) {
  try {
    // An empty list is kept too: it means a database answered that it has no name for the selector.
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(map)))
  } catch {
    // Blocked or full storage: the lookups still work, they are just not kept.
  }
}

// A selector's candidates never change, so they are kept for the session (an empty list means "none found").
const cache: SignatureMap = loadSaved()

export function clearSignatureCache() {
  cache.clear()
}

/** True when a database has answered for the selector, with a name or with none. A failed request is not an answer. */
export const isSignatureAnswered = (selector: Hex) => cache.has(selector.toLowerCase() as Hex)

const names = (entries: unknown): string[] =>
  Array.isArray(entries)
    ? entries.map((e) => (e as { name?: unknown }).name).filter((n): n is string => typeof n === 'string')
    : []

async function fromOpenchain(fetch: Fetch, functions: Hex[], events: Hex[], signal?: AbortSignal): Promise<SignatureMap | undefined> {
  const qs = new URLSearchParams()
  if (functions.length) qs.set('function', functions.join(','))
  if (events.length) qs.set('event', events.join(','))
  const body = await fetch(`https://api.openchain.xyz/signature-database/v1/lookup?${qs}&filter=true`, signal) as {
    ok?: boolean
    result?: { function?: Record<string, unknown>; event?: Record<string, unknown> }
  } | undefined
  if (!body?.ok || !body.result) return undefined
  const out: SignatureMap = new Map()
  for (const group of [body.result.function ?? {}, body.result.event ?? {}]) {
    for (const [sel, entries] of Object.entries(group)) out.set(sel.toLowerCase() as Hex, names(entries))
  }
  return out
}

async function from4byte(fetch: Fetch, selector: Hex, isEvent: boolean, signal?: AbortSignal): Promise<string[]> {
  const path = isEvent ? 'event-signatures' : 'signatures'
  const body = await fetch(`https://www.4byte.directory/api/v1/${path}/?hex_signature=${selector}`, signal) as {
    results?: { text_signature?: unknown }[]
  } | undefined
  return (body?.results ?? []).map((r) => r.text_signature).filter((t): t is string => typeof t === 'string')
}

/**
 * Looks up candidate text signatures for function/error selectors and event topics in openchain's
 * database, falling back to 4byte.directory for selectors openchain could not answer.
 */
export async function lookupSignatures(
  query: { selectors?: Hex[]; topics?: Hex[] },
  opts: { signal?: AbortSignal; fetch?: Fetch } = {},
): Promise<SignatureMap> {
  const fetch = tolerant(opts.fetch ?? fetchJson)
  const selectors = [...new Set((query.selectors ?? []).map((s) => s.toLowerCase() as Hex))]
  const topics = [...new Set((query.topics ?? []).map((s) => s.toLowerCase() as Hex))]
  const missingSel = selectors.filter((s) => !cache.has(s))
  const missingTopics = topics.filter((s) => !cache.has(s))

  if (missingSel.length || missingTopics.length) {
    const oc = await fromOpenchain(fetch, missingSel, missingTopics, opts.signal)
    const unanswered: [Hex, boolean][] = []
    for (const [list, isEvent] of [[missingSel, false], [missingTopics, true]] as const) {
      for (const s of list) {
        const found = oc?.get(s)
        if (found?.length) cache.set(s, found)
        else unanswered.push([s, isEvent])
      }
    }
    await Promise.all(unanswered.map(async ([s, isEvent]) => {
      const found = await from4byte(fetch, s, isEvent, opts.signal)
      // Only remember "nothing found" when openchain answered; a failed request may succeed next time.
      if (found.length || oc) cache.set(s, found)
    }))
    persist(cache)
  }

  const out: SignatureMap = new Map()
  for (const s of [...selectors, ...topics]) {
    const found = cache.get(s)
    if (found?.length) out.set(s, found)
  }
  return out
}
