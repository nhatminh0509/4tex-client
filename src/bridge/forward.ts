import { BRIDGE_METHODS } from './namespaces'

// Forwards a dapp's request to the wallet connected in this app. The bridge holds no key and signs nothing
// itself: every signature and transaction is the connected wallet's, approved in that wallet. The bridge only
// refuses what it must not pass on, and passes the rest on with its parameters unchanged.

/** The wallet connected in this app, as the bridge sees it. `request` is that wallet's own EIP-1193 provider. */
export type ForwardWallet = {
  address?: string
  chainId?: number
  request?: (args: { method: string; params?: unknown }) => Promise<unknown>
}

/** What the bridge knows about the session a request came in on; undefined once the session is gone. */
export type ForwardSession = { chainIds: number[] }

export type ForwardRequest = { method: string; params?: unknown; chainId: string }

export type RpcError = { code: number; message: string }
export type ForwardOutcome = { result: unknown } | { error: RpcError }

// EIP-1193 provider error codes.
const USER_REJECTED = 4001
const UNAUTHORIZED = 4100
const UNSUPPORTED_METHOD = 4200
const DISCONNECTED = 4900
const CHAIN_DISCONNECTED = 4901
const INTERNAL_ERROR = -32603

const fail = (code: number, message: string): ForwardOutcome => ({ error: { code, message } })

const forwarded = new Set<string>(BRIDGE_METHODS)

/** The address a signing method acts for, from its parameters; each method puts it in a different place. */
function signerOf(method: string, params: unknown): string | undefined {
  const list = Array.isArray(params) ? params : []
  if (method === 'personal_sign') return typeof list[1] === 'string' ? list[1] : undefined
  if (method === 'eth_signTypedData_v4') return typeof list[0] === 'string' ? list[0] : undefined
  if (method === 'eth_sendTransaction') {
    const tx = list[0] as { from?: unknown } | undefined
    return typeof tx?.from === 'string' ? tx.from : undefined
  }
  return undefined
}

/** The error to give the dapp for one thrown by the wallet: a wallet's own code and message are kept. */
export function toRpcError(e: unknown): RpcError {
  const err = e as { code?: unknown; message?: unknown; shortMessage?: unknown } | undefined
  const message = typeof err?.shortMessage === 'string' ? err.shortMessage
    : typeof err?.message === 'string' ? err.message : String(e)
  return { code: typeof err?.code === 'number' ? err.code : INTERNAL_ERROR, message: message.split('\n')[0] }
}

/**
 * Asks the user, in the bridge, whether a request may go on to the wallet. Only requests that would reach the
 * wallet are reviewed; refused ones and the ones the bridge answers itself never are.
 */
export type ReviewRequest = () => Promise<boolean>

/**
 * Answers a request: refused, answered by the bridge, or forwarded to the wallet. With `review`, a request that
 * would reach the wallet waits for the user's decision first, and is checked again afterwards against the wallet
 * as it is then, since its account or chain may have changed in the meantime.
 */
export async function forwardRequest(
  request: ForwardRequest,
  session: ForwardSession | undefined,
  getWallet: () => Promise<ForwardWallet>,
  review?: ReviewRequest,
): Promise<ForwardOutcome> {
  let checked = checkRequest(request, session, await getWallet())
  if (!('forward' in checked)) return checked
  if (review) {
    if (!(await review())) return fail(USER_REJECTED, 'The request was rejected in the bridge.')
    checked = checkRequest(request, session, await getWallet())
    if (!('forward' in checked)) return checked
  }
  try {
    return { result: await checked.forward({ method: request.method, params: request.params }) }
  } catch (e) {
    return { error: toRpcError(e) }
  }
}

type Checked = ForwardOutcome | { forward: NonNullable<ForwardWallet['request']> }

/** Refuses or answers a request, or hands back the wallet call that would forward it. */
function checkRequest(request: ForwardRequest, session: ForwardSession | undefined, wallet: ForwardWallet): Checked {
  const { method, params } = request
  if (!session) return fail(UNAUTHORIZED, 'This session was disconnected in the bridge.')
  if (!forwarded.has(method)) return fail(UNSUPPORTED_METHOD, `The bridge does not forward ${method}.`)
  if (!wallet.address || !wallet.chainId || !wallet.request) return fail(DISCONNECTED, 'No wallet is connected in the bridge app.')

  const [namespace, reference] = request.chainId.split(':')
  const chainId = Number(reference)
  if (namespace !== 'eip155' || !session.chainIds.includes(chainId)) {
    return fail(UNAUTHORIZED, `This session was not approved for ${request.chainId}.`)
  }

  // Accounts and chain are answered from the connection itself, so they never open a wallet prompt, and they
  // answer even while the wallet is on another chain: a dapp polls them and would otherwise think it was dropped.
  if (method === 'eth_accounts' || method === 'eth_requestAccounts') return { result: [wallet.address] }
  if (method === 'eth_chainId') return { result: `0x${wallet.chainId.toString(16)}` }

  // The bridge never switches the wallet's network: a signature or transaction for another chain is refused.
  if (chainId !== wallet.chainId) {
    return fail(CHAIN_DISCONNECTED, `The connected wallet is on chain ${wallet.chainId}, not ${chainId}. Switch it in the bridge app and retry.`)
  }

  const signer = signerOf(method, params)
  if (!signer || signer.toLowerCase() !== wallet.address.toLowerCase()) {
    return fail(UNAUTHORIZED, `The request is for ${signer ?? 'no account'}, but the connected wallet is ${wallet.address}.`)
  }
  return { forward: wallet.request }
}
