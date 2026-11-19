import { describe, expect, it } from 'vitest'
import { parseRoute, routeHref } from './hash-route'

const HASH = `0x${'ab'.repeat(32)}` as const

describe('parseRoute', () => {
  it('treats an empty or unknown hash as the home page', () => {
    expect(parseRoute('')).toEqual({ view: 'home' })
    expect(parseRoute('#/')).toEqual({ view: 'home' })
    expect(parseRoute('#/pool/1')).toEqual({ view: 'home' })
  })

  it('opens the swap page at #/swap', () => {
    expect(parseRoute('#/swap')).toEqual({ view: 'swap' })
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

describe('swap route', () => {
  it('carries the pool and its chain in the query and round-trips them', () => {
    const r = { view: 'swap', pool: `0x${'ab'.repeat(32)}`, chainId: 8453 } as const
    expect(routeHref(r)).toBe(`#/swap?pool=0x${'ab'.repeat(32)}&chain=8453`)
    expect(parseRoute(routeHref(r))).toEqual(r)
    expect(parseRoute('#/swap?pool=')).toEqual({ view: 'swap', pool: undefined, chainId: undefined })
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
    expect(routeHref(r)).toBe(`#/address/${ADDRESS.toLowerCase()}?chain=8453`)
    expect(parseRoute(routeHref(r))).toEqual(r)
    expect(routeHref({ view: 'address' })).toBe('#/address')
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
    expect(routeHref(r)).toBe(`#/tx/${HASH}?chain=1`)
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
    expect(routeHref(tx)).toBe(`#/tx/${HASH}?chain=8453&tab=trace`)
    expect(parseRoute(routeHref(tx))).toEqual(tx)
    const address = { view: 'address', address: '0x00000000000000000000000000000000000000AA', chainId: 1, tab: 'simulate' } as const
    expect(routeHref(address)).toBe('#/address/0x00000000000000000000000000000000000000aa?chain=1&tab=simulate')
    expect(parseRoute(routeHref(address))).toEqual(address)
  })

  it('leaves the default tab out of the URL and ignores an unknown tab', () => {
    expect(routeHref({ view: 'tx', hash: HASH, tab: 'overview' })).toBe(`#/tx/${HASH}`)
    expect(routeHref({ view: 'address', address: '0x00000000000000000000000000000000000000aa', tab: 'read' })).toBe('#/address/0x00000000000000000000000000000000000000aa')
    expect(parseRoute(`#/tx/${HASH}?tab=nope`)).toMatchObject({ tab: undefined })
    expect(parseRoute(`#/address/0x00000000000000000000000000000000000000aa?tab=read`)).toMatchObject({ tab: 'read' })
  })
})
