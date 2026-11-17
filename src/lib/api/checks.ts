import type { Assertion, Extraction, SentResponse } from './request'

/** Reads a value at a path such as `$.data.items[0].id`. A missing step gives `found: false`. */
export function readPath(json: unknown, path: string): { found: boolean; value?: unknown } {
  const trimmed = path.trim()
  if (!trimmed.startsWith('$')) return { found: false }
  const steps = trimmed.slice(1).match(/\.[^.[]+|\[\d+\]/g) ?? []
  let current: unknown = json
  for (const step of steps) {
    if (current === null || typeof current !== 'object') return { found: false }
    const key = step.startsWith('[') ? Number(step.slice(1, -1)) : step.slice(1)
    if (!Object.prototype.hasOwnProperty.call(current, key)) return { found: false }
    current = (current as Record<string | number, unknown>)[key]
  }
  return { found: true, value: current }
}

function parseBody(body: string): { ok: true; json: unknown } | { ok: false } {
  try {
    return { ok: true, json: JSON.parse(body) }
  } catch {
    return { ok: false }
  }
}

/** The text a value is stored as: a string as it is, anything else as JSON. */
export function textOf(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value)
}

/** Stores each extraction's value; a path that finds nothing gives no entry, and `missing` names it. */
export function extractValues(
  response: SentResponse, extractions: Extraction[],
): { values: Record<string, string>; missing: string[] } {
  const values: Record<string, string> = {}
  const missing: string[] = []
  const parsed = parseBody(response.body)
  for (const e of extractions) {
    if (!e.variable.trim()) continue
    const found = parsed.ok ? readPath(parsed.json, e.path) : { found: false }
    if (found.found) values[e.variable.trim()] = textOf(found.value)
    else missing.push(e.variable.trim())
  }
  return { values, missing }
}

export type CheckResult = { label: string; pass: boolean; detail: string }

/** Runs each assertion against the response. */
export function runAssertions(response: SentResponse, assertions: Assertion[]): CheckResult[] {
  const parsed = parseBody(response.body)
  return assertions.map((a): CheckResult => {
    if (a.kind === 'status') {
      const pass = response.status === a.status
      return { label: `Status is ${a.status}`, pass, detail: `Got ${response.status}` }
    }
    if (a.kind === 'max-time') {
      const pass = response.timeMs <= a.ms
      return { label: `Time is at most ${a.ms} ms`, pass, detail: `Took ${Math.round(response.timeMs)} ms` }
    }
    if (!parsed.ok) return { label: describe(a), pass: false, detail: 'The body is not JSON' }
    const found = readPath(parsed.json, a.path)
    if (a.kind === 'exists') {
      return { label: describe(a), pass: found.found, detail: found.found ? 'Found' : 'Not found' }
    }
    const actual = found.found ? textOf(found.value) : 'not found'
    const pass = found.found && actual === a.value.trim()
    return { label: describe(a), pass, detail: `Got ${actual}` }
  })
}

function describe(a: Assertion): string {
  if (a.kind === 'exists') return `${a.path} exists`
  if (a.kind === 'equals') return `${a.path} equals ${a.value}`
  return ''
}
