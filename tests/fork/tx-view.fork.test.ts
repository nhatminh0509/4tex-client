import { beforeAll, describe, expect, it } from 'vitest'
import { encodeFunctionData, getAddress, parseEther, type Abi, type Address, type Hex, type PublicClient } from 'viem'
import { base } from 'viem/chains'
import { setupFork, testHookAbi, HOOK_ADDRESS } from './setup-fork'
import { encodeV4Swap } from '../../src/v4/router'
import { universalRouterAbi } from '../../src/v4/abi'
import { revertDataOfTx } from '../../src/v4/result'
import { decodeTx, type DecodeDeps } from '../../src/explorer/decode'
import { decodeRevertWithGuess } from '../../src/explorer/revert'
import { clearAbiCache } from '../../src/explorer/resolve-abi'
import { decodeTrace, fetchCallTrace, type DecodedFrame, type TraceClient } from '../../src/explorer/trace'

const RPC = process.env.FORK_ANVIL_URL
if (!RPC) throw new Error('FORK_ANVIL_URL is not set; run `npm run test:fork`')

let env: Awaited<ReturnType<typeof setupFork>>
let pub: PublicClient
const HOOK = getAddress(HOOK_ADDRESS)

// Explorers and signature databases are left out so results do not depend on third-party services; the
// hook ABI stands in for one the user pasted.
const deps = (withHookAbi: boolean): DecodeDeps => ({
  client: pub,
  sources: [],
  userAbi: (_c, a: Address) => (withHookAbi && getAddress(a) === HOOK ? (testHookAbi() as Abi) : undefined),
  lookup: async () => new Map(),
})

/** Sends a v4 ETH → TKA exact-input swap through the router without simulating, so a revert is mined. */
async function sendSwap(hookData: Hex) {
  const { client, account, v4, ethPool } = env
  const plan = encodeV4Swap({ poolKey: ethPool, zeroForOne: true, mode: 'exactIn', amount: parseEther('0.1'), limit: 0n, hookData, recipient: account.address })
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600)
  const hash = await client.sendTransaction({
    account, chain: base, to: v4.universalRouter, value: plan.value, gas: 1_500_000n,
    data: encodeFunctionData({ abi: universalRouterAbi, functionName: 'execute', args: [plan.commands, plan.inputs, deadline] }),
  })
  const receipt = await client.waitForTransactionReceipt({ hash })
  const tx = await client.getTransaction({ hash })
  return { hash, receipt, tx }
}

const frames = (f: DecodedFrame): DecodedFrame[] => [f, ...f.calls.flatMap(frames)]

beforeAll(async () => {
  env = await setupFork(RPC)
  pub = env.client as unknown as PublicClient
  clearAbiCache()
})

describe('fork: transaction view decoding and call trace', () => {
  it('decodes a hooked v4 swap: router commands, built-in and pasted-ABI events, and the trace', async () => {
    const { hash, receipt, tx } = await sendSwap('0x1234')
    expect(receipt.status).toBe('success')

    const d = await decodeTx(deps(true), { chainId: base.id, to: tx.to, input: tx.input, blockNumber: receipt.blockNumber, logs: receipt.logs })
    expect(d.call).toMatchObject({ name: 'execute', source: 'built-in' })
    expect(d.routerCommands?.map((c) => c.name)).toEqual(['V4_SWAP', 'SWEEP'])
    expect(d.routerCommands?.[0].actions?.map((a) => a.name)).toEqual(['SWAP_EXACT_IN_SINGLE', 'SETTLE_ALL', 'TAKE_ALL'])
    const names = d.logs.map((l) => [l.decoded?.name, l.decoded?.source])
    expect(names).toContainEqual(['Swap', 'built-in'])
    expect(names).toContainEqual(['HookDataSeen', 'user'])
    expect(names).toContainEqual(['Transfer', 'built-in'])

    const trace = await fetchCallTrace(pub as unknown as TraceClient, hash, 'fork')
    expect(trace.status).toBe('ok')
    if (trace.status !== 'ok') return
    const { root } = await decodeTrace(deps(true), base.id, trace.root, receipt.blockNumber)
    expect(root.call?.name).toBe('execute')
    const all = frames(root)
    expect(all.find((f) => f.to === env.v4.poolManager && f.call?.name === 'unlock')).toBeDefined()
    const hookCall = all.find((f) => f.to === HOOK && f.call?.name === 'beforeSwap')
    expect(hookCall?.call?.source).toBe('user')
    expect(hookCall?.outputParams?.length).toBeGreaterThan(0)

    // Without the hook ABI the hook frames stay undecoded, and everything else still decodes.
    clearAbiCache()
    const { root: bare } = await decodeTrace(deps(false), base.id, trace.root, receipt.blockNumber)
    expect(bare.call?.name).toBe('execute')
    expect(frames(bare).filter((f) => f.to === HOOK).every((f) => f.call === undefined)).toBe(true)
  })

  it('decodes a mined hook revert to the hook error, in the summary and in the trace', async () => {
    const { hash, receipt, tx } = await sendSwap('0xdead')
    expect(receipt.status).toBe('reverted')

    const data = await revertDataOfTx(pub, hash)
    expect(data).toBeDefined()
    const summary = await decodeRevertWithGuess(data!, [testHookAbi() as Abi], { lookup: async () => new Map() })
    expect(summary[summary.length - 1]).toMatchObject({ name: 'Blocked' })
    expect(summary[summary.length - 1].target?.toLowerCase()).toBe(HOOK.toLowerCase())

    const d = await decodeTx(deps(true), { chainId: base.id, to: tx.to, input: tx.input, blockNumber: receipt.blockNumber, logs: receipt.logs })
    expect(d.routerCommands?.[0].name).toBe('V4_SWAP')

    const trace = await fetchCallTrace(pub as unknown as TraceClient, hash, 'fork')
    expect(trace.status).toBe('ok')
    if (trace.status !== 'ok') return
    const { root } = await decodeTrace(deps(true), base.id, trace.root, receipt.blockNumber)
    expect(root.error).toBeDefined()
    const hookFrame = frames(root).find((f) => f.to === HOOK && f.error)
    expect(hookFrame?.revert?.[0].name).toBe('Blocked')
    expect(hookFrame?.call?.name).toBe('beforeSwap')
  })
})
