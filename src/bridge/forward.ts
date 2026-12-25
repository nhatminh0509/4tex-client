import type { Hex } from 'viem'
import { BRIDGE_METHODS } from './namespaces'

// Forwards a dapp's request to the wallet connected in this app. The bridge holds no key and signs nothing
// itself: every signature and transaction is the connected wallet's, approved in that wallet. The bridge only
// refuses what it must not pass on, and passes the rest on with its parameters unchanged, except for calldata the
// user edited while reviewing the request.

/** The wallet connected in this app, as the bridge sees it. `request` is that wallet's own EIP-1193 provider. */
export type ForwardWallet = {
  address?: string
  chainId?: number
  request?: (args: { method: string; params?: unknown }) => Promise<unknown>
  /** Handles several transactions together, each on top of the ones before. Without it they are sent one by one. */
  batch?: (txs: unknown[]) => Promise<unknown>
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

/** The calldata the user changed in each transaction of a request, by position; undefined where it stays as asked. */
export type EditedCalldata = readonly (Hex | undefined)[]

/** The user's decision on a request: rejected, or approved, with the calldata they changed if any. */
export type ReviewDecision = { approved: false } | { approved: true; calldata?: EditedCalldata }

/**
 * Asks the user, in the bridge, whether a request may go on to the wallet. Only requests that would reach the
 * wallet are reviewed; refused ones and the ones the bridge answers itself never are.
 */
export type ReviewRequest = () => Promise<ReviewDecision>

/**
 * A transaction with other calldata; the same object when that changes nothing. The dapp's gas limit was for its own
 * calldata and may be too low for this one, so it is left out and the wallet estimates again.
 */
export function withCalldata(tx: unknown, data: Hex | undefined): unknown {
  if (data === undefined || typeof tx !== 'object' || tx === null) return tx
  const edited: Record<string, unknown> = { ...tx }
  const asked = edited.data ?? edited.input
  if (typeof asked === 'string' && asked.toLowerCase() === data.toLowerCase()) return tx
  // `input` is another name for `data`: a wallet given both, and different, refuses the transaction.
  for (const key of ['input', 'gas', 'gasLimit']) delete edited[key]
  return { ...edited, data }
}

/** The parameters of a wallet call with the calldata the user changed; only a transaction has any. */
export function withEditedCalldata(method: string, params: unknown, data: Hex | undefined): unknown {
  if (method !== 'eth_sendTransaction' || !Array.isArray(params)) return params
  const tx = withCalldata(params[0], data)
  return tx === params[0] ? params : [tx, ...params.slice(1)]
}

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
  let { params } = request
  if (review) {
    const decision = await review()
    if (!decision.approved) return fail(USER_REJECTED, 'The request was rejected in the bridge.')
    params = withEditedCalldata(request.method, params, decision.calldata?.[0])
    checked = checkRequest({ ...request, params }, session, await getWallet())
    if (!('forward' in checked)) return checked
  }
  try {
    return { result: await checked.forward({ method: request.method, params }) }
  } catch (e) {
    return { error: toRpcError(e) }
  }
}

/** Waits until the transaction at `index` of a batch has taken effect; throws when it did not. */
export type ConfirmTransaction = (hash: string, index: number) => Promise<void>

/**
 * Forwards transactions a dapp asked for as one batch. An ordinary wallet cannot make them succeed or fail
 * together, so each is sent only after the one before it was confirmed, and the first failure stops the rest.
 * `getSession` is read again before each one: once the session is gone, nothing more is sent.
 */
export async function forwardBatch(
  txs: unknown[],
  chainId: string,
  getSession: () => ForwardSession | undefined,
  getWallet: () => Promise<ForwardWallet>,
  confirm: ConfirmTransaction,
  review?: ReviewRequest,
): Promise<ForwardOutcome> {
  const toRequest = (tx: unknown): ForwardRequest => ({ method: 'eth_sendTransaction', params: [tx], chainId })
  let requests = txs.map(toRequest)
  const refusalBy = (wallet: ForwardWallet) =>
    requests.map((r) => checkRequest(r, getSession(), wallet)).find((c): c is ForwardOutcome => !('forward' in c))

  let wallet = await getWallet()
  let refusal = refusalBy(wallet)
  if (refusal) return refusal
  if (review) {
    const decision = await review()
    if (!decision.approved) return fail(USER_REJECTED, 'The request was rejected in the bridge.')
    txs = txs.map((tx, index) => withCalldata(tx, decision.calldata?.[index]))
    requests = txs.map(toRequest)
    wallet = await getWallet()
    refusal = refusalBy(wallet)
    if (refusal) return refusal
  }
  if (wallet.batch) {
    try {
      return { result: await wallet.batch(txs) }
    } catch (e) {
      return { error: toRpcError(e) }
    }
  }

  const stoppedAt = (index: number, error: RpcError): ForwardOutcome => ({
    error: {
      code: error.code,
      message: `Stopped at transaction ${index + 1} of ${txs.length}: ${error.message}${index > 0 ? ' The transactions before it were already sent.' : ''}`,
    },
  })
  let result: unknown
  for (const [index, request] of requests.entries()) {
    const outcome = await forwardRequest(request, getSession(), getWallet)
    if ('error' in outcome) return stoppedAt(index, outcome.error)
    result = outcome.result
    if (index === requests.length - 1) break
    try {
      await confirm(String(result), index)
    } catch (e) {
      return stoppedAt(index, toRpcError(e))
    }
  }
  return { result }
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
