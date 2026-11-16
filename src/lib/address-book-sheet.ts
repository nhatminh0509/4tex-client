// Transport between the address book and a Google Sheet. The sheet is read and written through a Google Apps Script
// web app (see scripts/address-book-sheet.gs), so the browser needs no Google sign-in. Both values are required:
// without them the address book stays in this browser only.
//   VITE_ADDRESS_BOOK_SHEET_URL    the web app URL (ends in /exec)
//   VITE_ADDRESS_BOOK_SHEET_TOKEN  the shared token the script checks (its TOKEN script property)
// The token is part of the built page, so it keeps out accidental writes, not determined ones.

/** One saved address as the sheet holds it. `slot` is the highlight color; a row with neither label nor slot is removed. */
export type SheetRow = { address: string; label?: string; slot?: number; chains?: number[] }

const SHEET_URL = (import.meta.env.VITE_ADDRESS_BOOK_SHEET_URL as string | undefined)?.trim() ?? ''
const SHEET_TOKEN = (import.meta.env.VITE_ADDRESS_BOOK_SHEET_TOKEN as string | undefined)?.trim() ?? ''

export const sheetEnabled = SHEET_URL !== '' && SHEET_TOKEN !== ''

const TIMEOUT_MS = 15_000

/** Keeps the rows the sheet sent that have the right shape; anything else is dropped rather than shown. */
export function parseRows(payload: unknown): SheetRow[] {
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { rows?: unknown }).rows)) {
    throw new Error(errorOf(payload) ?? 'The address book sheet sent an unexpected answer.')
  }
  const out: SheetRow[] = []
  for (const r of (payload as { rows: unknown[] }).rows) {
    if (!r || typeof r !== 'object') continue
    const row = r as Record<string, unknown>
    if (typeof row.address !== 'string' || !/^0x[0-9a-f]{40}$/i.test(row.address)) continue
    const out1: SheetRow = { address: row.address.toLowerCase() }
    if (typeof row.label === 'string' && row.label.trim()) out1.label = row.label.trim()
    if (typeof row.slot === 'number' && Number.isInteger(row.slot) && row.slot >= 0) out1.slot = row.slot
    if (Array.isArray(row.chains)) {
      const chains = [...new Set(row.chains.filter((c): c is number => typeof c === 'number' && Number.isInteger(c) && c > 0))]
      if (chains.length) out1.chains = chains
    }
    if (out1.label === undefined && out1.slot === undefined) continue
    out.push(out1)
  }
  return out
}

const errorOf = (payload: unknown): string | undefined => {
  const e = (payload as { error?: unknown } | null)?.error
  return typeof e === 'string' ? e : undefined
}

async function call(init: RequestInit & { url: string }): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(init.url, { ...init, signal: controller.signal })
    if (!res.ok) throw new Error(`The address book sheet answered ${res.status}.`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

/** Every saved address in the sheet. */
export async function fetchRows(): Promise<SheetRow[]> {
  const url = `${SHEET_URL}?action=list&token=${encodeURIComponent(SHEET_TOKEN)}`
  return parseRows(await call({ url }))
}

/**
 * Saves rows in the sheet and returns every row after the write, as the sheet now holds them (a highlight the
 * sheet already gave to another address is replaced by a free one, so the caller takes the returned rows as truth).
 * The body is sent as text/plain so the browser makes no preflight request, which Apps Script does not answer.
 */
export async function writeRows(rows: SheetRow[]): Promise<SheetRow[]> {
  const body = JSON.stringify({ token: SHEET_TOKEN, action: 'upsert', rows })
  return parseRows(await call({
    url: SHEET_URL,
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body,
  }))
}
