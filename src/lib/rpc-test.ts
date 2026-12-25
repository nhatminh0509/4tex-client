export type RpcTest = {
  /** The endpoint answered and serves the expected network. */
  ok: boolean
  /** The network the endpoint says it serves (`eth_chainId`). */
  chainId?: number
  block?: bigint
  ms: number
  /** The endpoint answered, but for another network. */
  wrongChain?: boolean
  error?: string
}

const TIMEOUT_MS = 8_000

/** One JSON-RPC request to an endpoint. Throws when it cannot be reached, answers with an error, or takes too long. */
export async function rpcCall(url: string, method: string, params: readonly unknown[] = [], signal: AbortSignal = AbortSignal.timeout(TIMEOUT_MS), fetchFn: typeof fetch = fetch): Promise<unknown> {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal,
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const body = (await res.json()) as { result?: unknown; error?: { message?: string } }
  if (body.error) throw new Error(body.error.message ?? 'RPC error')
  return body.result
}

/**
 * Asks an endpoint for its chain id and newest block, the way the app will, and reports whether it answers,
 * how fast, and whether it is for the expected network. A request the browser blocks (an endpoint without
 * CORS) shows as unreachable, since the app could not use it either.
 */
export async function testRpc(url: string, expectedChainId: number, fetchFn: typeof fetch = fetch): Promise<RpcTest> {
  const started = performance.now()
  const timeout = AbortSignal.timeout(TIMEOUT_MS)
  try {
    const [id, block] = await Promise.all([rpcCall(url, 'eth_chainId', [], timeout, fetchFn), rpcCall(url, 'eth_blockNumber', [], timeout, fetchFn)])
    const ms = Math.round(performance.now() - started)
    const chainId = Number(BigInt(String(id)))
    return { ok: chainId === expectedChainId, chainId, block: BigInt(String(block)), ms, wrongChain: chainId !== expectedChainId }
  } catch (e) {
    const ms = Math.round(performance.now() - started)
    const message = e instanceof Error ? e.message : String(e)
    const error = /abort|timeout/i.test(message) ? 'Timed out'
      : message === 'Failed to fetch' ? 'Could not reach it (offline, or the endpoint does not allow browser requests)'
      : message
    return { ok: false, ms, error }
  }
}
