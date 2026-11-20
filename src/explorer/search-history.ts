// The searches made in the explorer, kept in this browser so the search box can offer them again.
export type SearchEntry = { query: string; chainId: number }

export const HISTORY_LIMIT = 8
const KEY = '4tex:explorer-search-history'

const isEntry = (v: unknown): v is SearchEntry =>
  typeof v === 'object' && v !== null && typeof (v as SearchEntry).query === 'string' && typeof (v as SearchEntry).chainId === 'number'

/** The list with `entry` first, without an older repeat of it (case ignored), at most HISTORY_LIMIT long. */
export function withEntry(list: readonly SearchEntry[], entry: SearchEntry): SearchEntry[] {
  const same = (e: SearchEntry) => e.chainId === entry.chainId && e.query.toLowerCase() === entry.query.toLowerCase()
  return [entry, ...list.filter((e) => !same(e))].slice(0, HISTORY_LIMIT)
}

/** The saved searches, newest first, or none when storage is blocked or damaged. */
export function loadHistory(): SearchEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isEntry).slice(0, HISTORY_LIMIT) : []
  } catch {
    return []
  }
}

export function saveHistory(list: readonly SearchEntry[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    // Blocked or full storage: the search still works, it is just not remembered.
  }
}

export function clearHistory() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // Nothing to clear when the storage is blocked.
  }
}
