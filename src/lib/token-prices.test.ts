import { afterEach, describe, expect, it, vi } from 'vitest'
import { zeroAddress, type Address } from 'viem'
import { fetchTokenPrices, formatUsd, priceAddress, release, retain } from './token-prices'

const WETH = '0x4200000000000000000000000000000000000006' as Address

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('token price batching', () => {
  it('asks for every token of a chain in one request, and one request per chain', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ items: [] })))
    vi.stubGlobal('fetch', fetchMock)
    const a = '0x1111111111111111111111111111111111111111' as Address
    const b = '0x2222222222222222222222222222222222222222' as Address
    const c = '0x3333333333333333333333333333333333333333' as Address

    retain(8453, a)
    retain(8453, b)
    retain(8453, c)
    retain(1, a)
    await vi.advanceTimersByTimeAsync(50)

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const urls = fetchMock.mock.calls.map((call) => String(call[0]))
    expect(urls.find((u) => u.includes('/8453?'))).toContain(`addresses=${a},${b},${c}`)
    expect(urls.find((u) => u.includes('/1?'))).toContain(`addresses=${a}`)
    release(8453, a); release(8453, b); release(8453, c); release(1, a)
  })
})

describe('fetchTokenPrices', () => {
  it('keys each price by lowercase address and the native currency by the zero address', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      items: [
        { address: '', price: '1805.04', price_change_percentage_24h: -1.4 },
        { address: WETH, price: '1804.57' },
        { address: '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913', price: 'not a number' },
      ],
    })))
    vi.stubGlobal('fetch', fetchMock)

    const prices = await fetchTokenPrices(8453, [WETH])

    expect(fetchMock).toHaveBeenCalledWith(`https://wallet-api.pantograph.app/keyrings/tokens/all/8453?addresses=${WETH}`)
    expect(prices.get(zeroAddress)).toEqual({ usd: 1805.04, change24h: -1.4 })
    expect(prices.get(WETH)).toEqual({ usd: 1804.57, change24h: undefined })
    expect(prices.size).toBe(2)
  })

  it('throws when the API answers with an error status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })))
    await expect(fetchTokenPrices(8453, [WETH])).rejects.toThrow('503')
  })

  it('makes no request without addresses', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect((await fetchTokenPrices(8453, [])).size).toBe(0)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('formatUsd', () => {
  it('shows two decimals from one dollar up, and significant digits below', () => {
    expect(formatUsd(1804.5678)).toBe('$1,804.57')
    expect(formatUsd(0.999571)).toBe('$0.9996')
  })
})

describe('priceAddress', () => {
  it("prices the chain's wrapped native token as the native coin, and every other token as itself", () => {
    expect(priceAddress(8453, '0x4200000000000000000000000000000000000006')).toBe(zeroAddress)
    expect(priceAddress(1, '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2')).toBe(zeroAddress)
    const usdc = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'
    expect(priceAddress(8453, usdc)).toBe(usdc)
    // Base's WETH address is an ordinary token on a chain where it is not the wrapped native token.
    expect(priceAddress(42161, '0x4200000000000000000000000000000000000006')).toBe('0x4200000000000000000000000000000000000006')
  })
})
