/** A `{{name}}` in a URL, header, parameter or body is replaced by the active environment's value. */
const VARIABLE = /\{\{\s*([^{}\s]+)\s*\}\}/g

export type Variables = Record<string, string>

/** Replaces each `{{name}}` with its value; a name with no value stays as it is and is listed in `missing`. */
export function interpolate(text: string, vars: Variables): { text: string; missing: string[] } {
  const missing: string[] = []
  const out = text.replace(VARIABLE, (whole, name: string) => {
    if (Object.prototype.hasOwnProperty.call(vars, name)) return vars[name]
    if (!missing.includes(name)) missing.push(name)
    return whole
  })
  return { text: out, missing }
}

export type KeyValue = { key: string; value: string; enabled: boolean }

export type Assertion =
  | { kind: 'status'; status: number }
  | { kind: 'exists'; path: string }
  | { kind: 'equals'; path: string; value: string }
  | { kind: 'max-time'; ms: number }

/** A value taken from the JSON response and stored in the active environment. */
export type Extraction = { variable: string; path: string }

export type ApiRequest = {
  id: string
  name: string
  method: string
  url: string
  params: KeyValue[]
  headers: KeyValue[]
  body: string
  assertions: Assertion[]
  extractions: Extraction[]
}

export type BuiltRequest = {
  method: string
  url: string
  headers: Record<string, string>
  body?: string
  missing: string[]
}

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const

/** The request with its variables replaced and its enabled parameters appended to the URL. */
export function buildRequest(req: ApiRequest, vars: Variables): BuiltRequest {
  const missing: string[] = []
  const take = (text: string) => {
    const r = interpolate(text, vars)
    for (const name of r.missing) if (!missing.includes(name)) missing.push(name)
    return r.text
  }

  const base = take(req.url.trim())
  const query = req.params
    .filter((p) => p.enabled && p.key.trim())
    .map((p) => `${encodeURIComponent(take(p.key.trim()))}=${encodeURIComponent(take(p.value))}`)
  const url = query.length ? `${base}${base.includes('?') ? '&' : '?'}${query.join('&')}` : base

  const headers: Record<string, string> = {}
  for (const h of req.headers) {
    if (h.enabled && h.key.trim()) headers[take(h.key.trim())] = take(h.value)
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD' && req.body.trim() !== ''
  return {
    method: req.method,
    url,
    headers,
    body: hasBody ? take(req.body) : undefined,
    missing,
  }
}

export type SentResponse = {
  status: number
  statusText: string
  headers: [string, string][]
  body: string
  timeMs: number
  size: number
}

/** The dev server route that forwards a request to any URL; it exists only while `npm run dev` runs. */
export const PROXY_PATH = '/__api-proxy'

/**
 * Sends a built request. Through the dev proxy the browser talks to the dev server, which forwards the call, so
 * CORS does not apply. Without it the browser calls the URL itself, and a server that does not allow this origin
 * fails the request with a network error.
 */
export async function sendRequest(
  built: BuiltRequest,
  options: { proxy: boolean },
  fetchImpl: typeof fetch = fetch,
): Promise<SentResponse> {
  const target = options.proxy ? `${PROXY_PATH}?url=${encodeURIComponent(built.url)}` : built.url
  const started = performance.now()
  let res: Response
  try {
    res = await fetchImpl(target, { method: built.method, headers: built.headers, body: built.body })
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e)
    throw new Error(
      options.proxy
        ? `The dev proxy could not reach the server: ${reason}`
        : `The request failed before a response came back (${reason}). The server may not allow requests from this page; run npm run dev to use the local proxy.`,
    )
  }
  const body = await res.text()
  const timeMs = performance.now() - started
  return {
    status: res.status,
    statusText: res.statusText,
    headers: [...res.headers.entries()],
    body,
    timeMs,
    size: new TextEncoder().encode(body).length,
  }
}
