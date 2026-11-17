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

describe('decode route', () => {
  it('opens the decoder', () => {
    expect(parseRoute('#/decode')).toEqual({ view: 'decode' })
    expect(routeHref({ view: 'decode' })).toBe('#/decode')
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
