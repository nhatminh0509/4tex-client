import { HttpRequestError, TimeoutError, createTransport, fallback, http, type Transport } from 'viem'

// An RPC that just failed to answer (the network, a timeout, HTTP 5xx or 429) is tried last for a while, so
// the requests after it do not each wait for it to time out again.
const COOLDOWN_MS = 30_000
const cooling = new Map<string, number>()

/** Whether an error says the endpoint did not answer, as opposed to answering "no" (a revert, a bad request). */
export const isUnreachable = (e: unknown) => e instanceof TimeoutError || e instanceof HttpRequestError

/** `urls` with the ones that failed in the last 30 seconds moved to the end (the order is otherwise kept). */
export function orderByHealth(urls: readonly string[], now = Date.now()): string[] {
  const healthy: string[] = []
  const recent: string[] = []
  for (const u of urls) {
    const failedAt = cooling.get(u)
    ;(failedAt !== undefined && failedAt + COOLDOWN_MS > now ? recent : healthy).push(u)
  }
  return [...healthy, ...recent]
}

export const markUnreachable = (url: string, now = Date.now()) => { cooling.set(url, now) }
export const clearRpcHealth = () => cooling.clear()

/**
 * A transport that sends each request to the first URL of `urlsFor()` and, when that URL cannot be reached
 * or fails, to the next, with viem's rules for which errors are answers and not failures (a revert is
 * returned to the caller, not retried elsewhere). `urlsFor` is read on every request, so a changed list
 * takes effect at once.
 */
export function dynamicFallback(urlsFor: () => string[]): Transport {
  return ({ chain, timeout }) => {
    let key = ''
    let inner: ReturnType<Transport> | undefined
    const current = () => {
      const urls = orderByHealth(urlsFor())
      const k = urls.join('\n')
      if (!inner || k !== key) {
        key = k
        const transports = urls.map((url): Transport => (opts) => {
          const t = http(url)(opts)
          return {
            ...t,
            request: async (args: Parameters<typeof t.request>[0]) => {
              try {
                return await t.request(args)
              } catch (e) {
                if (isUnreachable(e)) markUnreachable(url)
                throw e
              }
            },
          }
        })
        inner = (transports.length ? fallback(transports, { retryCount: 1, rank: false }) : http())({ chain, retryCount: 0, timeout })
      }
      return inner
    }
    return createTransport({
      key: 'rpc-fallback',
      name: 'RPC fallback',
      type: 'rpc-fallback',
      timeout,
      retryCount: 0,
      request: ((args: { method: string; params?: unknown }) => current().request(args as never)) as never,
    })
  }
}
