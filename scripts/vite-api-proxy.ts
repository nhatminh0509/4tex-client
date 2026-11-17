import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

// Dev-only route for the API test tool: forwards a request to the URL in `?url=` so the browser is not subject to
// CORS. The route exists only while the Vite dev server runs; the production build has no server to serve it.

export const PROXY_PATH = '/__api-proxy'
// Headers that describe the hop to this server, or that would leak the page's cookies to the target.
const DROPPED_REQUEST_HEADERS = new Set(['host', 'origin', 'referer', 'cookie', 'connection', 'content-length', 'accept-encoding'])
const DROPPED_RESPONSE_HEADERS = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection'])

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

/** A request from another site is refused: its origin is not this server's host. */
function fromOtherSite(req: IncomingMessage): boolean {
  const origin = req.headers.origin
  if (!origin) return false
  try {
    return new URL(origin).host !== req.headers.host
  } catch {
    return true
  }
}

async function forward(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const reply = (status: number, text: string) => {
    res.statusCode = status
    res.setHeader('content-type', 'text/plain; charset=utf-8')
    res.end(text)
  }
  if (fromOtherSite(req)) return reply(403, 'Cross-origin proxy requests are refused.')

  const target = new URL(req.url ?? '/', 'http://proxy.local').searchParams.get('url')
  let targetUrl: URL
  try {
    targetUrl = new URL(target ?? '')
  } catch {
    return reply(400, 'Missing or invalid url parameter.')
  }
  if (targetUrl.protocol !== 'http:' && targetUrl.protocol !== 'https:') {
    return reply(400, 'Only http and https URLs can be proxied.')
  }

  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (!DROPPED_REQUEST_HEADERS.has(key) && typeof value === 'string') headers.set(key, value)
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const body = hasBody ? new Uint8Array(await readBody(req)) : undefined

  try {
    const upstream = await fetch(targetUrl, { method: req.method, headers, body })
    res.statusCode = upstream.status
    upstream.headers.forEach((value, key) => {
      if (!DROPPED_RESPONSE_HEADERS.has(key)) res.setHeader(key, value)
    })
    res.end(Buffer.from(await upstream.arrayBuffer()))
  } catch (e) {
    reply(502, `The target could not be reached: ${e instanceof Error ? e.message : String(e)}`)
  }
}

export function apiProxy(): Plugin {
  return {
    name: 'api-test-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(PROXY_PATH, (req, res) => {
        forward(req, res).catch(() => { if (!res.headersSent) res.statusCode = 500; res.end() })
      })
    },
  }
}
