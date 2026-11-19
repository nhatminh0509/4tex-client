import { describe, expect, it, vi } from 'vitest'
import {
  encodeAbiParameters, encodeErrorResult, encodeEventTopics, encodeFunctionData, getAddress, parseAbi, toEventSelector,
  type Address, type Hex,
} from 'viem'
import { getV4Chain } from '../v4/chains'
import { erc20Abi, poolManagerAbi, universalRouterAbi } from '../v4/abi'
import { KNOWN_ERRORS_ABI } from '../v4/errors'
import { MSG_SENDER, toRouterPlan, wrapEth } from '../router/commands'
import type { ProxyClient } from './proxy'
import { abiFromSignatures, decodeCall, decodeLog, decodeTx, type RawLog } from './decode'
import { decodeRevertWithGuess } from './revert'
import { erc20Transfers, nftTransfers, tokenMetadata } from './transfers'
import { parseTxHash } from './load-tx'

const BASE = getV4Chain(8453)
const TOKEN = getAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
const HOOK = getAddress('0x00000000000000000000000000000000000000C0')
const A = getAddress('0x00000000000000000000000000000000000000aa')
const B = getAddress('0x00000000000000000000000000000000000000bb')
const POOL_ID: Hex = `0x${'11'.repeat(32)}`

const transferLog = (token: Address, from: Address, to: Address, value: bigint, logIndex: number): RawLog => ({
  address: token, logIndex,
  topics: encodeEventTopics({ abi: erc20Abi, eventName: 'Transfer', args: { from, to } }) as Hex[],
  data: encodeAbiParameters([{ type: 'uint256' }], [value]),
})

const swapLog: RawLog = {
  address: BASE.poolManager, logIndex: 1,
  topics: encodeEventTopics({ abi: poolManagerAbi, eventName: 'Swap', args: { id: POOL_ID, sender: BASE.universalRouter } }) as Hex[],
  data: encodeAbiParameters(
    parseAbi(['function f(int128,int128,uint160,uint128,int24,uint24)'])[0].inputs,
    [-100n, 200n, 2n ** 96n, 10n ** 18n, -5, 3000],
  ),
}

const noProxy: ProxyClient = { getStorageAt: async () => undefined, readContract: async () => A }

describe('decodeCall / decodeLog', () => {
  it('decodes a call and a log, and refuses data that does not fit', () => {
    const data = encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [A, 5n] })
    expect(decodeCall(erc20Abi, data, 'user')).toMatchObject({ name: 'approve', signature: 'approve(address,uint256)', source: 'user' })
    expect(decodeCall(erc20Abi, '0x095ea7b3', 'user')).toBeUndefined()
    const log = decodeLog(poolManagerAbi, swapLog, 'built-in')
    expect(log?.name).toBe('Swap')
    expect(log?.params.find((p) => p.name === 'tick')?.value).toBe(-5)
    expect(log?.params.find((p) => p.name === 'id')?.indexed).toBe(true)
  })
})

describe('abiFromSignatures', () => {
  it('tries every indexed placement that fits the topic count', () => {
    const log = transferLog(TOKEN, A, B, 7n, 0)
    const abi = abiFromSignatures(['Transfer(address,address,uint256)'], 'event', log.topics.length)
    expect(abi).toHaveLength(3)
    const decoded = decodeLog(abi, log, 'guessed')
    expect(decoded?.params.map((p) => p.value)).toEqual([A, B, 7n])
  })

  it('picks the candidate whose encoding matches when signatures collide', () => {
    // A known 4-byte collision: both are 0xa9059cbb.
    const data = encodeFunctionData({ abi: parseAbi(['function transfer(address to, uint256 amount)']), args: [A, 5n] })
    const abi = abiFromSignatures(['many_msg_babbage(bytes1)', 'transfer(address,uint256)'], 'function')
    expect(decodeCall(abi, data, 'guessed')).toMatchObject({ name: 'transfer', signature: 'transfer(address,uint256)' })
  })
})

describe('decodeTx', () => {
  it('decodes a router call into commands, built-in events, and guesses unknown ones', async () => {
    const plan = toRouterPlan([wrapEth(MSG_SENDER, 1n)], 1n)
    const input = encodeFunctionData({ abi: universalRouterAbi, functionName: 'execute', args: [plan.commands, plan.inputs, 9n] })
    const hookEvent = parseAbi(['event Hooked(address indexed who, uint256 amount)'])
    const hookLog: RawLog = {
      address: HOOK, logIndex: 2,
      topics: encodeEventTopics({ abi: hookEvent, eventName: 'Hooked', args: { who: A } }) as Hex[],
      data: encodeAbiParameters([{ type: 'uint256' }], [3n]),
    }
    const lookup = vi.fn(async () => new Map([[toEventSelector(hookEvent[0]).toLowerCase() as Hex, ['Hooked(address,uint256)']]]))
    const out = await decodeTx(
      { client: noProxy, sources: [], userAbi: () => undefined, lookup },
      { chainId: 8453, to: BASE.universalRouter, input, logs: [transferLog(TOKEN, A, B, 1n, 0), swapLog, hookLog] },
    )
    expect(out.call).toMatchObject({ name: 'execute', source: 'built-in' })
    expect(out.routerCommands?.[0].name).toBe('WRAP_ETH')
    expect(out.logs.map((l) => [l.decoded?.name, l.decoded?.source])).toEqual([
      ['Transfer', 'built-in'], ['Swap', 'built-in'], ['Hooked', 'guessed'],
    ])
    expect(lookup).toHaveBeenCalledWith({ selectors: [], topics: [hookLog.topics[0]] }, expect.anything())
  })

  it('uses a pasted ABI for an unverified contract and skips the signature lookup', async () => {
    const hookAbi = parseAbi(['function poke(uint256 n)'])
    const lookup = vi.fn()
    const out = await decodeTx(
      { client: noProxy, sources: [], userAbi: (_c, a) => (a === HOOK ? hookAbi : undefined), lookup },
      { chainId: 8453, to: HOOK, input: encodeFunctionData({ abi: hookAbi, args: [4n] }), logs: [] },
    )
    expect(out.call).toMatchObject({ name: 'poke', source: 'user' })
    expect(out.contracts[HOOK].source).toBe('user')
    expect(lookup).not.toHaveBeenCalled()
  })

  it('leaves the call undecoded when nothing knows it', async () => {
    const out = await decodeTx(
      { client: noProxy, sources: [], userAbi: () => undefined, lookup: async () => new Map() },
      { chainId: 8453, to: HOOK, input: '0x12345678', logs: [] },
    )
    expect(out.call).toBeUndefined()
  })
})

describe('erc20Transfers / tokenMetadata', () => {
  it('keeps ERC20 transfers in log order and skips ERC721 transfers', () => {
    const nft: RawLog = { ...transferLog(TOKEN, A, B, 0n, 1), topics: [...transferLog(TOKEN, A, B, 0n, 1).topics, `0x${'00'.repeat(31)}01`], data: '0x' }
    const out = erc20Transfers([transferLog(TOKEN, A, B, 5n, 0), nft, transferLog(TOKEN, B, A, 2n, 2)])
    expect(out.map((t) => [t.logIndex, t.value])).toEqual([[0, 5n], [2, 2n]])
  })

  it('reads name, symbol and decimals, leaving failures empty', async () => {
    const meta = await tokenMetadata({
      multicall: async () => [
        { status: 'success', result: 'USD Coin' }, { status: 'success', result: 'USDC' }, { status: 'success', result: 6 },
        { status: 'failure' }, { status: 'failure' }, { status: 'failure' },
      ],
    }, [TOKEN, A, TOKEN])
    expect(meta[TOKEN]).toEqual({ name: 'USD Coin', symbol: 'USDC', decimals: 6 })
    expect(meta[A]).toEqual({ name: undefined, symbol: undefined, decimals: undefined })
  })
})

describe('nftTransfers', () => {
  const erc1155Abi = parseAbi([
    'event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)',
    'event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values)',
  ])
  const ZERO = getAddress('0x0000000000000000000000000000000000000000')

  it('reads an ERC-721 transfer (token id in the fourth topic) and skips ERC-20 transfers', () => {
    const erc20 = transferLog(TOKEN, A, B, 5n, 0)
    const mint: RawLog = { address: TOKEN, logIndex: 1, topics: [...transferLog(TOKEN, ZERO, B, 0n, 1).topics, `0x${(3232450).toString(16).padStart(64, '0')}`], data: '0x' }
    expect(nftTransfers([erc20, mint])).toEqual([
      { logIndex: 1, standard: 'ERC-721', token: TOKEN, from: ZERO, to: B, tokenId: 3232450n, amount: 1n },
    ])
  })

  it('reads ERC-1155 single and batch transfers, one entry per id', () => {
    const single: RawLog = {
      address: TOKEN, logIndex: 4,
      topics: encodeEventTopics({ abi: erc1155Abi, eventName: 'TransferSingle', args: { operator: A, from: A, to: B } }) as Hex[],
      data: encodeAbiParameters([{ type: 'uint256' }, { type: 'uint256' }], [7n, 3n]),
    }
    const batch: RawLog = {
      address: TOKEN, logIndex: 5,
      topics: encodeEventTopics({ abi: erc1155Abi, eventName: 'TransferBatch', args: { operator: A, from: B, to: A } }) as Hex[],
      data: encodeAbiParameters([{ type: 'uint256[]' }, { type: 'uint256[]' }], [[1n, 2n], [10n, 20n]]),
    }
    expect(nftTransfers([single, batch]).map((t) => [t.logIndex, t.standard, t.from, t.to, t.tokenId, t.amount])).toEqual([
      [4, 'ERC-1155', A, B, 7n, 3n],
      [5, 'ERC-1155', B, A, 1n, 10n],
      [5, 'ERC-1155', B, A, 2n, 20n],
    ])
  })
})

describe('decodeRevertWithGuess', () => {
  const hookAbi = parseAbi(['error NotAllowed(address user)'])
  const wrapped = encodeErrorResult({
    abi: KNOWN_ERRORS_ABI, errorName: 'WrappedError',
    args: [HOOK, '0x575e24b4', encodeErrorResult({ abi: hookAbi, errorName: 'NotAllowed', args: [A] }), '0x'],
  })

  it('decodes a hook error inside WrappedError with the resolved ABI', async () => {
    const frames = await decodeRevertWithGuess(wrapped, [hookAbi], { lookup: vi.fn() })
    expect(frames.map((f) => f.name)).toEqual(['WrappedError', 'NotAllowed'])
    expect(frames[1].target).toBe(HOOK)
  })

  it('guesses the innermost error from the signature database when no ABI has it', async () => {
    const frames = await decodeRevertWithGuess(wrapped, [], {
      lookup: async (q) => new Map([[q.selectors![0].toLowerCase() as Hex, ['NotAllowed(address)']]]),
    })
    expect(frames[1]).toMatchObject({ name: 'NotAllowed', guessed: true, target: HOOK, args: [A] })
  })
})

describe('parseTxHash', () => {
  it('accepts a 32-byte hash and rejects anything else', () => {
    expect(parseTxHash(`  0x${'AB'.repeat(32)} `)).toBe(`0x${'ab'.repeat(32)}`)
    expect(parseTxHash('0x1234')).toBeUndefined()
    expect(parseTxHash(A)).toBeUndefined()
  })
})
