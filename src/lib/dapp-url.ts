// The address of a dapp the user opens inside the bridge page.

export type DappUrl = { ok: true; url: string } | { ok: false; error: string }

const isLocal = (hostname: string) => hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '127.0.0.1' || hostname === '[::1]'

/** Checks what the user typed. A missing scheme is filled in: https, or http for a site on this machine. */
export function parseDappUrl(input: string, pageOrigin: string): DappUrl {
  const text = input.trim()
  if (!text) return { ok: false, error: "Enter the dapp's link." }
  let url: URL
  try {
    const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text)
    url = new URL(hasScheme ? text : `https://${text}`)
    if (!hasScheme && isLocal(url.hostname)) url = new URL(`http://${text}`)
  } catch {
    return { ok: false, error: 'This is not a valid link.' }
  }
  // A page loaded over https may not embed one loaded over http, except from this machine.
  const allowed = url.protocol === 'https:' || (url.protocol === 'http:' && (isLocal(url.hostname) || pageOrigin.startsWith('http:')))
  if (!allowed) return { ok: false, error: 'Only https:// links can be opened here.' }
  // "https://known-dapp.org@other.site" opens other.site.
  if (url.username || url.password) return { ok: false, error: 'The link must not contain a user name or password.' }
  if (url.origin === pageOrigin) return { ok: false, error: "This is this app's own link. Enter another dapp's." }
  return { ok: true, url: url.href }
}

const STORAGE_KEY = 'bridge-iframe-url'

/** The dapp opened last, to fill in the field with; it is never opened by itself. */
export function loadDappUrl(): string {
  try {
    return localStorage.getItem(STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveDappUrl(url: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, url)
  } catch {
    // Storage can be unavailable; the field then starts empty next time.
  }
}
