import { describe, expect, it } from 'vitest'
import { pad, type Address, type Hex } from 'viem'
import { assetKey, buildMoves, movesEth, netByAddress, parseAssetKey, swapOf } from './money-flow'
import type { DecodedFrame } from './trace'
import type { TokenTransfer } from './transfers'

const USER = '0x0A7Bc629be5FA46FF2A18A1aCdF10F3b1AaA754D' as Address
const ROUTER = '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D' as Address
const PAIR = '0x12D18DdF9b607c065A93099330811aE7EdE9468b' as Address
const TOKEN = '0x74FC71d0CE3c404f91986eB8Cb12dBb6BdbC74e3' as Address
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as Address

/** A call frame; `depth` is set from where it sits in the tree, as the trace decoder does. */
const frame = (from: Address, to: Address | undefined, value: bigint, calls: DecodedFrame[] = [], input: Hex = '0x', type = 'CALL', error?: string): DecodedFrame => {
  const at = (f: DecodedFrame, depth: number): DecodedFrame => ({ ...f, depth, calls: f.calls.map((c) => at(c, depth + 1)) })
  return at({ id: '', depth: 0, type, from, to, value, input, calls, error }, 0)
}
const transfer = (logIndex: number, token: Address, from: Address, to: Address, value: bigint): TokenTransfer => ({ logIndex, token, from, to, value })
const transferCall = (token: Address, to: Address, value: bigint, from: Address) =>
  frame(from, token, 0n, [], `0xa9059cbb${pad(to, { size: 32 }).slice(2)}${pad(`0x${value.toString(16)}`, { size: 32 }).slice(2)}` as Hex)
const transferFromCall = (token: Address, sender: Address, to: Address, value: bigint, caller: Address) =>
  frame(caller, token, 0n, [], `0x23b872dd${pad(sender, { size: 32 }).slice(2)}${pad(to, { size: 32 }).slice(2)}${pad(`0x${value.toString(16)}`, { size: 32 }).slice(2)}` as Hex)

const SOLD = 642_496_515n
const UNWRAPPED = 95_744_970_484_267n

// The swap of the explorer example, in call order: the router pulls TOKEN from the user into the pair; the pair
// sends WETH to the router; WETH's withdraw sends the ETH to the router; the router sends the ETH to the user.
const swapTree = frame(USER, ROUTER, 0n, [
  transferFromCall(TOKEN, USER, PAIR, SOLD, ROUTER),
  frame(ROUTER, PAIR, 0n, [transferCall(WETH, ROUTER, UNWRAPPED, PAIR)]),
  frame(ROUTER, WETH, 0n, [frame(WETH, ROUTER, UNWRAPPED)]),
  frame(ROUTER, USER, UNWRAPPED),
])
const swapTransfers = [transfer(3, TOKEN, USER, PAIR, SOLD), transfer(7, WETH, PAIR, ROUTER, UNWRAPPED)]

describe('buildMoves', () => {
  it('follows the call order: the token pulled in, the WETH moved, the ETH unwrapped, the ETH sent on', () => {
    expect(buildMoves(swapTree, swapTransfers).map((m) => [m.token ?? 'native', m.from, m.to])).toEqual([
      [TOKEN, USER, PAIR],
      [WETH, PAIR, ROUTER],
      ['native', WETH, ROUTER],
      ['native', ROUTER, USER],
    ])
  })

  it('places a token transfer by its call, not by its log position', () => {
    // The log of the second transfer comes first, but its call runs after the first one's call.
    const tree = frame(USER, ROUTER, 0n, [transferCall(TOKEN, PAIR, 5n, USER), transferCall(WETH, PAIR, 7n, USER)])
    const moves = buildMoves(tree, [transfer(1, WETH, USER, PAIR, 7n), transfer(9, TOKEN, USER, PAIR, 5n)])
    expect(moves.map((m) => m.token)).toEqual([TOKEN, WETH])
  })

  it('puts the value the user sent with the transaction first', () => {
    const moves = buildMoves(frame(USER, ROUTER, 5n, [frame(ROUTER, PAIR, 0n)]), [transfer(4, TOKEN, PAIR, USER, 1n)])
    expect(moves[0]).toMatchObject({ token: undefined, from: USER, to: ROUTER, value: 5n })
  })

  it('leaves out a call that reverted, and every call under it', () => {
    const reverted = frame(ROUTER, USER, 9n, [frame(USER, PAIR, 2n)], '0x', 'CALL', 'Reverted')
    expect(buildMoves(frame(USER, ROUTER, 0n, [reverted]), [])).toEqual([])
  })

  it('does not count a delegatecall that only shows its caller\'s value', () => {
    const delegate = frame(ROUTER, PAIR, 5n, [], '0x', 'DELEGATECALL')
    expect(buildMoves(frame(USER, ROUTER, 0n, [delegate]), [])).toEqual([])
    expect(movesEth(delegate)).toBe(false)
  })

  it('falls back to log order without a trace', () => {
    const moves = buildMoves(undefined, [transfer(9, TOKEN, USER, PAIR, 5n), transfer(2, WETH, PAIR, USER, 1n)])
    expect(moves.map((m) => m.token)).toEqual([WETH, TOKEN])
  })
})

describe('netByAddress and swapOf', () => {
  it('nets what the user sent and received, and names the swap', () => {
    const net = netByAddress(buildMoves(swapTree, swapTransfers), USER).find((r) => r.address === USER)!.net
    expect(net.get(TOKEN.toLowerCase())).toBe(-SOLD)
    expect(net.get('native')).toBe(UNWRAPPED)
    expect(swapOf(net)).toEqual({ spent: TOKEN.toLowerCase(), received: 'native' })
  })

  it('names no swap when the user only sent a token', () => {
    const net = netByAddress(buildMoves(undefined, [transfer(1, TOKEN, USER, PAIR, 5n)]), USER).find((r) => r.address === USER)!.net
    expect(swapOf(net)).toBeUndefined()
  })

  it('lists the sender first, and every other address with a non-zero net', () => {
    const rows = netByAddress(buildMoves(swapTree, swapTransfers), USER)
    expect(rows[0].address).toBe(USER)
    expect(rows.every((r) => r.address === USER || r.net.size > 0)).toBe(true)
    expect(rows.find((r) => r.address === PAIR)!.net.get(TOKEN.toLowerCase())).toBe(SOLD)
  })
})

describe('buildMoves with wrapping', () => {
  const amount = (v: bigint) => pad(`0x${v.toString(16)}`, { size: 32 }).slice(2)
  it('puts the unwrap (WETH into its contract) before the ETH the contract pays out', () => {
    const tree = frame(USER, ROUTER, 0n, [
      frame(ROUTER, WETH, 0n, [frame(WETH, ROUTER, UNWRAPPED)], `0x2e1a7d4d${amount(UNWRAPPED)}` as Hex),
    ])
    const unwrap: TokenTransfer = { logIndex: 2, token: WETH, from: ROUTER, to: WETH, value: UNWRAPPED, kind: 'unwrap' }
    expect(buildMoves(tree, [unwrap]).map((m) => [m.token ?? 'native', m.from, m.to, m.kind])).toEqual([
      [WETH, ROUTER, WETH, 'unwrap'],
      ['native', WETH, ROUTER, undefined],
    ])
  })

  it('puts the wrap (WETH out of its contract) after the ETH paid into deposit()', () => {
    const tree = frame(USER, ROUTER, 5n, [frame(ROUTER, WETH, 5n, [], '0xd0e30db0')])
    const wrap: TokenTransfer = { logIndex: 0, token: WETH, from: WETH, to: ROUTER, value: 5n, kind: 'wrap' }
    expect(buildMoves(tree, [wrap]).map((m) => [m.token ?? 'native', m.from, m.to])).toEqual([
      ['native', USER, ROUTER],
      ['native', ROUTER, WETH],
      [WETH, WETH, ROUTER],
    ])
  })
})

describe('NFTs in the money flow', () => {
  const NFT = '0x7c5f5a4bbd8fd63184577525326123b519429bdc' as Address
  const id = (v: bigint) => pad(`0x${v.toString(16)}`, { size: 32 }).slice(2)
  const nft = (logIndex: number, from: Address, to: Address, tokenId: bigint) =>
    ({ logIndex, standard: 'ERC-721' as const, token: NFT, from, to, tokenId, amount: 1n })

  it('places an NFT transfer at its safeTransferFrom call, between the payments around it', () => {
    const tree = frame(USER, ROUTER, 5n, [
      frame(ROUTER, NFT, 0n, [], `0x42842e0e${pad(PAIR, { size: 32 }).slice(2)}${pad(USER, { size: 32 }).slice(2)}${id(7n)}` as Hex),
      frame(ROUTER, PAIR, 5n),
    ])
    expect(buildMoves(tree, [], [nft(0, PAIR, USER, 7n)]).map((m) => [m.token ?? 'native', m.from, m.to, m.tokenId])).toEqual([
      ['native', USER, ROUTER, undefined],
      [NFT, PAIR, USER, 7n],
      ['native', ROUTER, PAIR, undefined],
    ])
  })

  it('without a trace, merges NFT and token transfers in log order', () => {
    const moves = buildMoves(undefined, [transfer(2, TOKEN, USER, PAIR, 1n)], [nft(1, PAIR, USER, 7n)])
    expect(moves.map((m) => m.tokenId)).toEqual([7n, undefined])
  })

  it('counts each NFT as its own asset in the net flow, and as one side of a swap', () => {
    const moves = buildMoves(undefined, [transfer(1, TOKEN, USER, PAIR, 9n)], [nft(2, PAIR, USER, 7n)])
    const user = netByAddress(moves, USER)[0]
    expect(user.net).toEqual(new Map([[TOKEN.toLowerCase(), -9n], [assetKey({ token: NFT, tokenId: 7n }), 1n]]))
    expect(swapOf(user.net)).toEqual({ spent: TOKEN.toLowerCase(), received: `${NFT}#7` })
    expect(parseAssetKey(`${NFT}#7`)).toEqual({ token: NFT, tokenId: 7n })
  })
})
