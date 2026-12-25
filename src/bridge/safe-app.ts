import {
  getAddress, hashMessage, hashTypedData, isAddress, isHex, keccak256, numberToHex, stringify, stringToHex,
  type Chain, type Hex,
} from 'viem'
import type { TypedTypes } from '../explorer/eip712-types'
import { domainType } from '../explorer/typed-data'
import {
  forwardBatch, forwardRequest, type EditedCalldata, type ForwardOutcome, type ForwardSession, type ForwardWallet, type ReviewDecision,
} from './forward'

// Answers a dapp opened in an iframe on the bridge page. A page cannot put a wallet into another site's window, so
// the bridge speaks the Safe Apps protocol instead: messages between the frame and the page around it, which dapps
// that support Safe already use to connect by themselves. The dapp takes the account for a Safe; behind it is the
// wallet the bridge forwards to, or an impersonated address. The bridge holds no key here either.
// Protocol: https://github.com/safe-global/safe-apps-sdk (packages/safe-apps-sdk and safe-apps-provider).

/** The SDK version the answers are marked with; the SDK in the dapp drops an answer without one. */
const SDK_VERSION = '9.1.0'

/** The reads a dapp may run through the page's RPC. Anything that signs or sends has its own message instead. */
const READ_METHODS = new Set([
  'eth_blockNumber', 'eth_call', 'eth_chainId', 'eth_estimateGas', 'eth_feeHistory', 'eth_gasPrice', 'eth_getBalance',
  'eth_getBlockByHash', 'eth_getBlockByNumber', 'eth_getCode', 'eth_getLogs', 'eth_getStorageAt',
  'eth_getTransactionByHash', 'eth_getTransactionCount', 'eth_getTransactionReceipt', 'eth_maxPriorityFeePerGas',
])

export type SafeAppResponse =
  | { id: string; success: true; version: string; data: unknown }
  | { id: string; success: false; version: string; error: string }

/** A signature, a transaction or a batch of them, waiting for the user's decision before it reaches the wallet. */
export type FrameRequest = {
  key: string
  /** The origin the message came from, as the browser reports it: a page cannot claim another one. */
  origin: string
  /** Whether that is another site than the one the user opened. */
  foreign: boolean
  method: 'personal_sign' | 'eth_signTypedData_v4' | 'eth_sendTransaction'
  /** The parameters of each wallet call: one, or one per transaction of a batch. */
  calls: unknown[][]
  chainId: string
}

export type FrameSnapshot = {
  requests: FrameRequest[]
  /** The site last given the account; none until a dapp asks for it. */
  givenTo?: string
  /** The transaction of a batch being waited for before the next one is sent. */
  confirming?: { step: number; total: number }
}

export type SafeAppDeps = {
  /** The account and chain the dapp sees. Read without waiting: see `getSafeInfo` below. */
  identity: () => { address?: string; chainId?: number }
  getWallet: () => Promise<ForwardWallet>
  reviewRequests: () => boolean
  chain: (chainId: number) => Chain | undefined
  rpc: (chainId: number, method: string, params: unknown[]) => Promise<unknown>
  /** Waits until a transaction is mined and succeeded; throws when it was not. */
  confirm: (chainId: number, hash: Hex) => Promise<void>
  appOrigin: string
}

/** An origin without its `www.`, which sites add or drop by redirecting. */
const siteOf = (origin: string) => origin.replace('://www.', '://')

type Transaction = { from: string; to: string; value: Hex; data: Hex }

const recordOf = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? value as Record<string, unknown> : {})

/** The wallet's form of a transaction a dapp sends: the value may come as decimal or hex text, or as a number. */
function walletTransaction(tx: unknown, index: number, from: string): Transaction {
  const { to, value, data } = recordOf(tx)
  const name = `Transaction ${index + 1}`
  if (typeof to !== 'string' || !isAddress(to, { strict: false })) throw new Error(`${name} has no valid recipient.`)
  if (data !== undefined && data !== null && data !== '' && (!isHex(data) || data.length % 2 !== 0)) throw new Error(`${name} has data that is not hex.`)
  let amount: Hex
  try {
    amount = numberToHex(BigInt((value || 0) as string | number | bigint))
  } catch {
    throw new Error(`${name} has a value that is not a whole number of wei.`)
  }
  return { from, to, value: amount, data: (data || '0x') as Hex }
}

/**
 * Typed data as a wallet takes it. Dapps may leave out the domain's own type and the primary type, which libraries
 * fill in; a wallet given neither would hash an empty domain and sign something else.
 */
export function walletTypedData(input: unknown): { json: string; hash: Hex } {
  const { domain: rawDomain, types: rawTypes, message, primaryType } = recordOf(input)
  const domain = Object.fromEntries(Object.entries(recordOf(rawDomain)).filter(([, value]) => value !== undefined && value !== null))
  const types = recordOf(rawTypes) as TypedTypes
  const structs = Object.keys(types).filter((name) => name !== 'EIP712Domain')
  if (!structs.length || !structs.every((name) => Array.isArray(types[name]))) throw new Error('The dapp sent typed data without types.')

  const usedByOthers = new Set(structs.flatMap((name) => types[name].map((f) => String(f?.type).replace(/\[.*$/, '')).filter((t) => t !== name)))
  const roots = structs.filter((name) => !usedByOthers.has(name))
  const primary = typeof primaryType === 'string' && primaryType ? primaryType : roots.length === 1 ? roots[0] : undefined
  if (!primary) throw new Error('The dapp sent typed data without its primary type.')

  const json = stringify({ types: { EIP712Domain: domainType(domain), ...types }, domain, primaryType: primary, message })
  try {
    return { json, hash: hashTypedData(JSON.parse(json)) }
  } catch {
    // The hash only names the signature for the dapp; whether the data can be signed is for the wallet to say.
    return { json, hash: keccak256(stringToHex(json)) }
  }
}

export type SafeAppHost = ReturnType<typeof createSafeAppHost>

export function createSafeAppHost(deps: SafeAppDeps) {
  let snapshot: FrameSnapshot = { requests: [] }
  const listeners = new Set<() => void>()
  const update = (next: Partial<FrameSnapshot>) => {
    snapshot = { ...snapshot, ...next }
    listeners.forEach((l) => l())
  }

  // The site the user opened, and which opening of it this is: closing or reopening the frame ends what the page
  // before it asked for.
  let openedSite: string | undefined
  let opening = 0
  let nextKey = 1

  // The user's decision on each pending request, by its key.
  const decisions = new Map<string, (decision: ReviewDecision) => void>()
  const decide = (key: string, decision: ReviewDecision) => {
    const resolve = decisions.get(key)
    if (!resolve) return
    decisions.delete(key)
    update({ requests: snapshot.requests.filter((r) => r.key !== key) })
    resolve(decision)
  }

  const signatures = new Map<string, unknown>()
  const sent = new Set<string>()

  const account = () => {
    const { address, chainId } = deps.identity()
    if (!address || !chainId) throw new Error('No wallet is connected in the bridge app.')
    if (!deps.chain(chainId)) throw new Error(`The bridge app does not support chain ${chainId}.`)
    return { address: getAddress(address), chainId }
  }

  const resultOf = (outcome: ForwardOutcome): unknown => {
    if ('error' in outcome) throw new Error(outcome.error.message)
    return outcome.result
  }

  /** Puts the calls to the wallet, after the user's decision when one is due. */
  async function forward(origin: string, method: FrameRequest['method'], calls: unknown[][], chainId: number): Promise<unknown> {
    const mine = opening
    const session = (): ForwardSession | undefined => (mine === opening ? { chainIds: [chainId] } : undefined)
    const request: FrameRequest = { key: `frame:${nextKey++}`, origin, foreign: siteOf(origin) !== openedSite, method, calls, chainId: `eip155:${chainId}` }
    // A page the user did not open is always reviewed: the wallet would show this app as the one asking, not that page.
    const review = deps.reviewRequests() || request.foreign
      ? () => new Promise<ReviewDecision>((resolve) => {
          decisions.set(request.key, resolve)
          update({ requests: [...snapshot.requests, request] })
        })
      : undefined
    if (calls.length === 1) {
      return resultOf(await forwardRequest({ method, params: calls[0], chainId: request.chainId }, session(), deps.getWallet, review))
    }
    const total = calls.length
    const confirm = async (hash: string, index: number) => {
      sent.add(hash)
      update({ confirming: { step: index + 1, total } })
      try {
        await deps.confirm(chainId, hash as Hex)
      } finally {
        if (mine === opening) update({ confirming: undefined })
      }
    }
    return resultOf(await forwardBatch(calls.map(([tx]) => tx), request.chainId, session, deps.getWallet, confirm, review))
  }

  async function sendTransactions(params: unknown, origin: string) {
    const { address, chainId } = account()
    const { txs } = recordOf(params)
    if (!Array.isArray(txs) || !txs.length) throw new Error('No transactions were passed.')
    // The gas a dapp gives is for a Safe's inner call, not for this transaction, so the wallet estimates its own.
    const calls = txs.map((tx, index) => [walletTransaction(tx, index, address)])
    const hash = await forward(origin, 'eth_sendTransaction', calls, chainId)
    sent.add(String(hash))
    return { safeTxHash: hash }
  }

  /** The state of a transaction by the hash it was answered with, which here is its real hash and not a Safe's. */
  async function transactionDetails(params: unknown) {
    const { address, chainId } = account()
    const hash = String(recordOf(params).safeTxHash ?? '')
    if (!isHex(hash)) throw new Error('Not a transaction hash.')
    const [receipt, tx] = (await Promise.all([
      deps.rpc(chainId, 'eth_getTransactionReceipt', [hash]),
      deps.rpc(chainId, 'eth_getTransactionByHash', [hash]),
    ])) as [{ status?: string } | null, { to?: string; value?: string; input?: string } | null]
    if (!receipt && !tx && !sent.has(hash)) throw new Error('No such transaction.')
    const to = { value: tx?.to ?? '' }
    const value = tx?.value ? BigInt(tx.value).toString() : '0'
    const input = tx?.input ?? '0x'
    return {
      safeAddress: address,
      txId: hash,
      txHash: hash,
      txStatus: !receipt ? 'AWAITING_EXECUTION' : receipt.status === '0x1' ? 'SUCCESS' : 'FAILED',
      executedAt: null,
      txInfo: { type: 'Custom', to, dataSize: String((input.length - 2) / 2), value, isCancellation: false },
      txData: { hexData: input, dataDecoded: null, to, value, operation: 0 },
      detailedExecutionInfo: null,
      safeAppInfo: null,
    }
  }

  function chainInfo() {
    const { chainId } = account()
    const chain = deps.chain(chainId)!
    const explorer = chain.blockExplorers?.default.url.replace(/\/$/, '')
    return {
      chainId: String(chainId),
      chainName: chain.name,
      // Safe's short name of a chain only builds links to app.safe.global, which has no page for this account.
      shortName: chain.name,
      nativeCurrency: { ...chain.nativeCurrency, logoUri: '' },
      blockExplorerUriTemplate: {
        address: explorer ? `${explorer}/address/{{address}}` : '',
        txHash: explorer ? `${explorer}/tx/{{txHash}}` : '',
        api: '',
      },
    }
  }

  async function rpcCall(params: unknown) {
    const { chainId } = account()
    const { call, params: args } = recordOf(params)
    const list = Array.isArray(args) ? args : []
    // Asks for signatures to be returned instead of recorded on chain, which is what happens here anyway.
    if (call === 'safe_setSettings') return { offChainSigning: true }
    if (typeof call !== 'string' || !READ_METHODS.has(call)) throw new Error(`The bridge does not run ${String(call)}.`)
    return deps.rpc(chainId, call, list)
  }

  const answers: Record<string, (params: unknown, origin: string) => unknown> = {
    // Must answer at once, with nothing awaited: wagmi's Safe connector gives up after 10 ms by default.
    getSafeInfo: () => {
      const { address, chainId } = account()
      return {
        safeAddress: address, chainId, owners: [address], threshold: 1, isReadOnly: false,
        nonce: 0, implementation: '', modules: [], fallbackHandler: null, guard: null, version: null,
      }
    },
    getEnvironmentInfo: () => ({ origin: deps.appOrigin }),
    getChainInfo: chainInfo,
    rpcCall,
    sendTransactions,
    getTxBySafeTxHash: transactionDetails,
    signMessage: async (params, origin) => {
      const { address, chainId } = account()
      const { message } = recordOf(params)
      if (typeof message !== 'string') throw new Error('The dapp sent no message to sign.')
      const raw = isHex(message) && message.length % 2 === 0 ? message : stringToHex(message)
      const signature = await forward(origin, 'personal_sign', [[raw, address]], chainId)
      const messageHash = hashMessage({ raw })
      signatures.set(messageHash, signature)
      return { messageHash, signature }
    },
    signTypedMessage: async (params, origin) => {
      const { address, chainId } = account()
      const { json, hash } = walletTypedData(recordOf(params).typedData)
      const signature = await forward(origin, 'eth_signTypedData_v4', [[address, json]], chainId)
      signatures.set(hash, signature)
      return { messageHash: hash, signature }
    },
    getOffChainSignature: (hash) => signatures.get(String(hash)) ?? '',
    wallet_getPermissions: () => [],
  }

  return {
    /** Starts over for the page the user opens, or for none: what the page before it asked for is rejected. */
    open(url: string | undefined) {
      openedSite = url ? siteOf(new URL(url).origin) : undefined
      opening++
      signatures.clear()
      sent.clear()
      snapshot.requests.forEach((r) => decide(r.key, { approved: false }))
      update({ requests: [], givenTo: undefined, confirming: undefined })
    },
    /** Handles one message from the frame. Messages that are not the Safe Apps SDK's are left alone. */
    receive(data: unknown, origin: string, respond: (response: SafeAppResponse) => void) {
      const { id, method, params, env } = recordOf(data)
      if (typeof id !== 'string' || typeof method !== 'string' || typeof recordOf(env).sdkVersion !== 'string') return
      const mine = opening
      const succeed = (result: unknown) => { if (mine === opening) respond({ id, success: true, version: SDK_VERSION, data: result }) }
      const refuse = (e: unknown) => {
        if (mine === opening) respond({ id, success: false, version: SDK_VERSION, error: (e instanceof Error ? e.message : String(e)).split('\n')[0] })
      }
      const answer = Object.hasOwn(answers, method) ? answers[method] : undefined
      if (!answer) return refuse(`The bridge does not support ${method}.`)
      try {
        const result = answer(params, origin)
        if (result instanceof Promise) result.then(succeed, refuse)
        else succeed(result)
        // Only after the answer is on its way, so that showing it on the page does not hold the answer up.
        if (method === 'getSafeInfo' && snapshot.givenTo !== origin) update({ givenTo: origin })
      } catch (e) {
        refuse(e)
      }
    },
    /** Lets a pending request go on to the wallet, with the calldata the user changed if any. */
    approveRequest: (key: string, calldata?: EditedCalldata) => decide(key, { approved: true, calldata }),
    rejectRequest: (key: string) => decide(key, { approved: false }),
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
