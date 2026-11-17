import type { Route } from './hash-route'

// How often and how recently each tool was opened in this browser. Only the counts and the last time are kept,
// under one localStorage key; the home page ranks them into "Recent" and "Most used".

export type ToolUsage = Partial<Record<Route['view'], { count: number; last: number }>>

const STORAGE_KEY = 'tool-usage:v1'

export function loadToolUsage(): ToolUsage {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as ToolUsage) : {}
  } catch {
    return {}
  }
}

export function recordToolUse(view: Route['view'], now = Date.now()): ToolUsage {
  const usage = loadToolUsage()
  const prev = usage[view]
  const next = { ...usage, [view]: { count: (prev?.count ?? 0) + 1, last: now } }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
  } catch {
    // Storage can be unavailable (private mode, blocked site data); the counts then last only this page load.
  }
  return next
}

/** The views opened most recently first, at most `limit`. */
export function recentViews(usage: ToolUsage, limit: number): Route['view'][] {
  return (Object.keys(usage) as Route['view'][])
    .filter((v) => usage[v])
    .sort((a, b) => usage[b]!.last - usage[a]!.last)
    .slice(0, limit)
}

/** The views opened most often first (ties go to the more recent one), at most `limit`. */
export function frequentViews(usage: ToolUsage, limit: number): Route['view'][] {
  return (Object.keys(usage) as Route['view'][])
    .filter((v) => usage[v])
    .sort((a, b) => usage[b]!.count - usage[a]!.count || usage[b]!.last - usage[a]!.last)
    .slice(0, limit)
}
