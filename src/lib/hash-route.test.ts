import { describe, expect, it } from 'vitest'
import { parseRoute, routeHref } from './hash-route'
import type { SimulationQuery } from './simulation-query'

const HASH = `0x${'ab'.repeat(32)}` as const

describe('parseRoute', () => {
  it('treats an empty or unknown hash as the home page', () => {
    expect(parseRoute('')).toEqual({ view: 'home' })
    expect(parseRoute('#/')).toEqual({ view: 'home' })
    expect(parseRoute('#/pool/1')).toEqual({ view: 'home' })
  })

  it('opens the swap page at #/swap', () => {
    expect(parseRoute('#/swap')).toEqual({ view: 'swap', pools: undefined, chainId: undefined })
    expect(routeHref({ view: 'swap' })).toBe('#/swap')
    expect(routeHref({ view: 'home' })).toBe('#/')
  })

  it('reads the tx view with an optional hash and known chain', () => {
    expect(parseRoute('#/tx')).toEqual({ view: 'tx', hash: undefined, chainId: undefined })
    expect(parseRoute(`#/tx/${HASH.toUpperCase().replace('0X', '0x')}?chain=8453`)).toEqual({ view: 'tx', hash: HASH, chainId: 8453 })
    expect(parseRoute('#/tx/0x1234')).toMatchObject({ hash: undefined })
  })

  it('ignores a chain that is not configured', () => {
    expect(parseRoute(`#/tx/${HASH}?chain=999999`)).toEqual({ view: 'tx', hash: HASH, chainId: undefined })
    expect(parseRoute(`#/tx/${HASH}?chain=abc`)).toMatchObject({ chainId: undefined })
  })
})

describe('smart swap route', () => {
  const WETH = '0x4200000000000000000000000000000000000006'
  const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
  it('carries the chain and the two tokens, and round-trips them', () => {
    const r = { view: 'smart-swap', chainId: 8453, tokenIn: WETH, tokenOut: USDC } as const
    expect(routeHref(r)).toBe(`#/smart-swap?chain=8453&in=${WETH}&out=${USDC}`)
    expect(parseRoute(routeHref(r))).toEqual(r)
    expect(routeHref({ view: 'smart-swap' })).toBe('#/smart-swap')
  })

  it('checksums the tokens and drops a token that is not an address', () => {
    expect(parseRoute(`#/smart-swap?in=${USDC.toLowerCase()}&out=0x12`)).toEqual({ view: 'smart-swap', chainId: undefined, tokenIn: USDC, tokenOut: undefined })
  })
})

describe('swap route', () => {
  it('carries one pool and its chain in the query and round-trips them', () => {
    const r = { view: 'swap', pools: [`0x${'ab'.repeat(32)}`], chainId: 8453 } as const
    expect(routeHref(r)).toBe(`#/swap?pool=0x${'ab'.repeat(32)}&chain=8453`)
    expect(parseRoute(routeHref(r))).toEqual(r)
    expect(parseRoute('#/swap?pool=')).toEqual({ view: 'swap', pools: undefined, chainId: undefined })
  })

  it('carries a chain of pools in order, and round-trips it', () => {
    const r = { view: 'swap', pools: [`0x${'ab'.repeat(32)}`, `0x${'cd'.repeat(20)}`], chainId: 8453 } as const
    expect(routeHref(r)).toBe(`#/swap?pools=0x${'ab'.repeat(32)},0x${'cd'.repeat(20)}&chain=8453`)
    expect(parseRoute(routeHref(r))).toEqual(r)
    expect(parseRoute('#/swap?pools=,0xab,')).toMatchObject({ pools: ['0xab'] })
  })

  it('opens old multi-hop links on the swap page', () => {
    expect(parseRoute('#/multihop?pools=0xab,0xcd&chain=8453')).toEqual({ view: 'swap', pools: ['0xab', '0xcd'], chainId: 8453 })
    expect(parseRoute('#/multihop')).toEqual({ view: 'swap', pools: undefined, chainId: undefined })
  })
})

describe('chain sync route', () => {
  it('opens the tool and drops anything given in the link', () => {
    expect(parseRoute('#/chain-sync')).toEqual({ view: 'chain-sync' })
    expect(parseRoute('#/chain-sync?docs=abc')).toEqual({ view: 'chain-sync' })
    expect(routeHref({ view: 'chain-sync' })).toBe('#/chain-sync')
  })
})

describe('epoch route', () => {
  it('carries the input in the query and round-trips it', () => {
    expect(routeHref({ view: 'epoch', input: '2023-11-14T22:13:20Z' })).toBe('#/epoch?input=2023-11-14T22%3A13%3A20Z')
    expect(parseRoute('#/epoch?input=2023-11-14T22%3A13%3A20Z')).toEqual({ view: 'epoch', input: '2023-11-14T22:13:20Z' })
    expect(routeHref({ view: 'epoch', input: '' })).toBe('#/epoch')
    expect(parseRoute('#/epoch')).toEqual({ view: 'epoch', input: undefined })
  })
})

describe('decode route', () => {
  it('opens the decoder', () => {
    expect(parseRoute('#/decode')).toEqual({ view: 'decode' })
    expect(routeHref({ view: 'decode' })).toBe('#/decode')
  })

  it('carries the decoder input in the query and round-trips it', () => {
    const calldata = { view: 'decode', query: { data: '0xd6bda275' } } as const
    expect(routeHref(calldata)).toBe('#/decode?data=0xd6bda275')
    expect(parseRoute(routeHref(calldata))).toEqual(calldata)
    expect(parseRoute('#/decode?data=0xd6bda275')).toEqual(calldata)

    const event = { view: 'decode', query: { mode: 'event', topics: '0xaa,0xbb', eventData: '0x01' } } as const
    expect(parseRoute(routeHref(event))).toEqual(event)
  })

  it('leaves out empty fields', () => {
    expect(routeHref({ view: 'decode', query: { data: '' } })).toBe('#/decode')
    expect(parseRoute('#/decode?data=')).toEqual({ view: 'decode' })
  })
})

describe('address route', () => {
  const ADDRESS = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'
  it('opens an address on a known chain, in any letter case', () => {
    expect(parseRoute(`#/address/${ADDRESS.toLowerCase()}?chain=11155111`)).toEqual({ view: 'address', address: ADDRESS, chainId: 11155111 })
    expect(parseRoute('#/address')).toEqual({ view: 'address', address: undefined, chainId: undefined })
    expect(parseRoute('#/address/0x1234?chain=999999')).toEqual({ view: 'address', address: undefined, chainId: undefined })
  })

  it('round-trips', () => {
    const r = { view: 'address', address: ADDRESS, chainId: 8453 } as const
    expect(routeHref(r)).toBe(`#/explorer/${ADDRESS.toLowerCase()}?chain=8453`)
    expect(parseRoute(routeHref(r))).toEqual(r)
    expect(routeHref({ view: 'address' })).toBe('#/explorer')
  })

  it('keeps the section in the URL, and leaves the default transactions section out', () => {
    const contract = { view: 'address', address: ADDRESS, chainId: 8453, section: 'contract' } as const
    expect(routeHref(contract)).toBe(`#/explorer/${ADDRESS.toLowerCase()}?chain=8453&section=contract`)
    expect(parseRoute(routeHref(contract))).toEqual(contract)
    expect(routeHref({ view: 'address', address: ADDRESS, chainId: 8453, section: 'transactions' })).toBe(`#/explorer/${ADDRESS.toLowerCase()}?chain=8453`)
    expect(parseRoute(`#/address/${ADDRESS.toLowerCase()}?chain=8453&section=bogus`)).toEqual({ view: 'address', address: ADDRESS, chainId: 8453, section: undefined })
  })
})

describe('nft route', () => {
  const CONTRACT = '0x7C5f5A4bBd8fD63184577525326123B519429bDc'
  it('opens one token of a contract on a known chain', () => {
    expect(parseRoute(`#/nft/${CONTRACT.toLowerCase()}/3232450?chain=8453`)).toEqual({ view: 'nft', contract: CONTRACT, tokenId: 3232450n, chainId: 8453 })
    expect(parseRoute('#/nft')).toEqual({ view: 'nft', contract: undefined, tokenId: undefined, chainId: undefined })
    expect(parseRoute(`#/nft/${CONTRACT}/-1`)).toEqual({ view: 'nft', contract: CONTRACT, tokenId: undefined, chainId: undefined })
    expect(parseRoute(`#/nft/${CONTRACT}/0x10`)).toMatchObject({ tokenId: undefined })
  })

  it('round-trips, keeping an id larger than a JavaScript number exactly', () => {
    const r = { view: 'nft', contract: CONTRACT, tokenId: 2n ** 255n + 1n, chainId: 8453 } as const
    expect(routeHref(r)).toBe(`#/nft/${CONTRACT.toLowerCase()}/${2n ** 255n + 1n}?chain=8453`)
    expect(parseRoute(routeHref(r))).toEqual(r)
    expect(routeHref({ view: 'nft' })).toBe('#/nft')
  })
})

describe('bridge route', () => {
  it('opens the Wallet Connect bridge', () => {
    expect(parseRoute('#/bridge')).toEqual({ view: 'bridge' })
    expect(routeHref({ view: 'bridge' })).toBe('#/bridge')
  })

  it('keeps the iframe tab in the link, and ignores a tab it does not know', () => {
    expect(routeHref({ view: 'bridge', tab: 'iframe' })).toBe('#/bridge?tab=iframe')
    expect(parseRoute('#/bridge?tab=iframe')).toEqual({ view: 'bridge', tab: 'iframe' })
    expect(routeHref({ view: 'bridge', tab: 'walletconnect' })).toBe('#/bridge')
    expect(parseRoute('#/bridge?tab=other')).toEqual({ view: 'bridge' })
  })
})

describe('abis route', () => {
  it('opens the ABI library', () => {
    expect(parseRoute('#/abis')).toEqual({ view: 'abis' })
    expect(parseRoute('#/abis/anything?chain=1')).toEqual({ view: 'abis' })
    expect(routeHref({ view: 'abis' })).toBe('#/abis')
  })
})

describe('addresses route', () => {
  it('opens the address book', () => {
    expect(parseRoute('#/addresses')).toEqual({ view: 'addresses' })
    expect(parseRoute('#/addresses/x?chain=1')).toEqual({ view: 'addresses' })
    expect(routeHref({ view: 'addresses' })).toBe('#/addresses')
  })
})

describe('rpc route', () => {
  it('opens the RPC settings', () => {
    expect(parseRoute('#/rpc')).toEqual({ view: 'rpc' })
    expect(parseRoute('#/rpc/x?chain=1')).toEqual({ view: 'rpc' })
    expect(routeHref({ view: 'rpc' })).toBe('#/rpc')
  })
})

describe('routeHref', () => {
  it('round-trips', () => {
    const r = { view: 'tx', hash: HASH, chainId: 1 } as const
    expect(routeHref(r)).toBe(`#/explorer/${HASH}?chain=1`)
    expect(parseRoute(routeHref(r))).toEqual(r)
  })
})

describe('convert route', () => {
  it('keeps the units, the value and the box it was typed in', () => {
    const query = { from: 'ether', to: 'wei', value: '1.5', in: 'b' as const }
    expect(routeHref({ view: 'convert', query })).toBe('#/convert?from=ether&to=wei&value=1.5&in=b')
    expect(parseRoute('#/convert?from=ether&to=wei&value=1.5&in=b')).toEqual({ view: 'convert', query })
  })

  it('is plain without a query', () => {
    expect(routeHref({ view: 'convert' })).toBe('#/convert')
    expect(parseRoute('#/convert')).toEqual({ view: 'convert' })
  })
})

describe('tab in the tx and address routes', () => {
  it('reads the tab from the query and round-trips it', () => {
    const tx = { view: 'tx', hash: HASH, chainId: 8453, tab: 'trace' } as const
    expect(routeHref(tx)).toBe(`#/explorer/${HASH}?chain=8453&tab=trace`)
    expect(parseRoute(routeHref(tx))).toEqual(tx)
    const address = { view: 'address', address: '0x00000000000000000000000000000000000000AA', chainId: 1, tab: 'simulate' } as const
    expect(routeHref(address)).toBe('#/explorer/0x00000000000000000000000000000000000000aa?chain=1&tab=simulate')
    expect(parseRoute(routeHref(address))).toEqual(address)
  })

  it('leaves the default tab out of the URL and ignores an unknown tab', () => {
    expect(routeHref({ view: 'tx', hash: HASH, tab: 'overview' })).toBe(`#/explorer/${HASH}`)
    expect(routeHref({ view: 'address', address: '0x00000000000000000000000000000000000000aa', tab: 'read' })).toBe('#/explorer/0x00000000000000000000000000000000000000aa')
    expect(parseRoute(`#/tx/${HASH}?tab=nope`)).toMatchObject({ tab: undefined })
    expect(parseRoute(`#/address/0x00000000000000000000000000000000000000aa?tab=read`)).toMatchObject({ tab: 'read' })
  })
})

describe('explorer route', () => {
  const EXPLORER_ADDRESS = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238'
  it('opens a transaction or an address from one route', () => {
    expect(parseRoute(`#/explorer/${HASH}?chain=8453`)).toEqual({ view: 'tx', hash: HASH, chainId: 8453, tab: undefined })
    expect(parseRoute(`#/explorer/${EXPLORER_ADDRESS.toLowerCase()}?chain=8453`)).toEqual({ view: 'address', address: EXPLORER_ADDRESS, chainId: 8453, tab: undefined, section: undefined })
    expect(parseRoute('#/explorer')).toEqual({ view: 'address', address: undefined, chainId: undefined, tab: undefined, section: undefined })
  })

  it('still reads the links from before it, which the app moves to the explorer route', () => {
    expect(parseRoute(`#/tx/${HASH}?chain=8453`)).toEqual({ view: 'tx', hash: HASH, chainId: 8453, tab: undefined })
    expect(parseRoute(`#/address/${EXPLORER_ADDRESS.toLowerCase()}?chain=8453`)).toEqual({ view: 'address', address: EXPLORER_ADDRESS, chainId: 8453, tab: undefined, section: undefined })
  })
})

describe('signatures route', () => {
  it('round-trips the tab and leaves the default one out', () => {
    expect(routeHref({ view: 'sign' })).toBe('#/sign')
    expect(routeHref({ view: 'sign', tab: 'message' })).toBe('#/sign')
    expect(routeHref({ view: 'sign', tab: 'verify' })).toBe('#/sign?tab=verify')
    expect(parseRoute('#/sign?tab=verify')).toEqual({ view: 'sign', tab: 'verify' })
    expect(parseRoute('#/sign?tab=nope')).toEqual({ view: 'sign' })
    expect(parseRoute('#/sign?tab=recover')).toEqual({ view: 'sign', tab: 'recover' })
  })

  it('round-trips the input of a tab, leaving out empty values', () => {
    const route = { view: 'sign', tab: 'verify', query: { kind: 'typed', text: '{"a":1}', sig: '0x12', addr: '0xabc' } } as const
    expect(parseRoute(routeHref(route))).toEqual(route)
    expect(routeHref({ view: 'sign', tab: 'verify', query: { kind: '', sig: '0x12', addr: '' } })).toBe('#/sign?tab=verify&sig=0x12')
    expect(parseRoute('#/sign?msg=hi&hex=')).toEqual({ view: 'sign', tab: undefined, query: { msg: 'hi' } })
  })
})

describe('simulation route', () => {
  const sim: SimulationQuery = {
    from: '0x1111111111111111111111111111111111111111',
    to: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    data: '0xa9059cbb',
    value: 5n,
    gas: 100000n,
    block: 123n,
    overrides: [{ address: '0x2222222222222222222222222222222222222222', balance: 10n, nonce: 3, stateDiff: [{ slot: '0x01', value: '0x02' }] }],
    rpc: 'http://127.0.0.1:8545',
  }

  it('carries the whole call in the query and round-trips it', () => {
    const route = { view: 'simulation', chainId: 8453, sim, tab: 'logs' } as const
    expect(parseRoute(routeHref(route))).toEqual(route)
  })

  it('leaves out what the call does not set, and the default tab', () => {
    const href = routeHref({ view: 'simulation', chainId: 8453, sim: { to: sim.to, block: 1n }, tab: 'overview' })
    expect(href).toBe('#/simulation?chain=8453&to=0x833589fcd6edb6e08f4c7c32d4f71b54bda02913&block=1')
  })

  it('names no call when the link has neither a target nor data, or bad values', () => {
    expect(parseRoute('#/simulation?chain=8453')).toEqual({ view: 'simulation', sim: undefined, chainId: 8453, tab: undefined })
    expect(parseRoute('#/simulation?to=0x12&value=abc&overrides=[1]').view).toBe('simulation')
    expect(parseRoute('#/simulation?to=0x833589fcd6edb6e08f4c7c32d4f71b54bda02913&value=abc&overrides=nope')).toEqual({
      view: 'simulation', sim: { to: sim.to }, chainId: undefined, tab: undefined,
    })
  })
})

describe('utility tool routes', () => {
  it('keeps the input as query parameters, leaving empty values out', () => {
    expect(routeHref({ view: 'hash' })).toBe('#/hash')
    expect(routeHref({ view: 'hash', query: { input: 'abc', as: '' } })).toBe('#/hash?input=abc')
    expect(parseRoute('#/hash?input=abc&as=')).toEqual({ view: 'hash', query: { input: 'abc' } })
    expect(parseRoute('#/ens')).toEqual({ view: 'ens', query: undefined })
  })

  it('reads back what it writes', () => {
    const route = { view: 'abi-encode', query: { types: 'uint256, address', values: '1\n0x01' } } as const
    expect(parseRoute(routeHref(route))).toEqual(route)
  })
})
