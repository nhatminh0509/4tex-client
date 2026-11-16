import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  defaultRpcUrls, effectiveRpcUrls, getRpcUrls, getRpcVersion, maskRpcUrl, normalizeRpcList, parseRpcUrl, setRpcUrls, subscribeRpcConfig,
} from './rpc-config'

beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() { return data.size },
  })
})
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('parseRpcUrl', () => {
  it('accepts https URLs, and plain http only for a local node', () => {
    expect(parseRpcUrl(' https://rpc.example.com/v1/KEY ')).toEqual({ url: 'https://rpc.example.com/v1/KEY' })
    expect(parseRpcUrl('http://127.0.0.1:8546')).toEqual({ url: 'http://127.0.0.1:8546' })
    expect(parseRpcUrl('http://localhost:8545').url).toBeDefined()
    expect(parseRpcUrl('http://rpc.example.com').error).toMatch(/https/)
    expect(parseRpcUrl('wss://rpc.example.com').error).toMatch(/http/)
  })

  it('rejects text that is not a URL, an empty value, and credentials in the URL', () => {
    expect(parseRpcUrl('').error).toBeDefined()
    expect(parseRpcUrl('rpc.example.com').error).toMatch(/valid URL/)
    expect(parseRpcUrl('https://user:pass@rpc.example.com').error).toMatch(/user name and password/)
  })
})

describe('normalizeRpcList', () => {
  it('keeps valid URLs in order and drops duplicates that differ only by case or a trailing slash', () => {
    expect(normalizeRpcList([
      'https://a.example.com', 'nope', 7, 'https://A.example.com/', 'https://b.example.com/x', 'http://insecure.example.com', 'https://b.example.com/x/',
    ])).toEqual(['https://a.example.com', 'https://b.example.com/x'])
    expect(normalizeRpcList(['https://k.example.com/?key=1', 'https://k.example.com/?key=2'])).toHaveLength(2)
  })
})

describe('the saved list', () => {
  it('is kept per network in order, and an empty list removes it', () => {
    setRpcUrls(8453, ['https://one.example.com', 'https://two.example.com'])
    setRpcUrls(1, ['https://eth.example.com'])
    expect(getRpcUrls(8453)).toEqual(['https://one.example.com', 'https://two.example.com'])
    expect(getRpcUrls(1)).toEqual(['https://eth.example.com'])
    expect(getRpcUrls(10)).toEqual([])
    setRpcUrls(8453, [])
    expect(getRpcUrls(8453)).toEqual([])
    expect(localStorage.getItem('rpc-urls:8453')).toBeNull()
  })

  it('ignores damaged or unsafe stored values', () => {
    localStorage.setItem('rpc-urls:8453', '{nope')
    expect(getRpcUrls(8453)).toEqual([])
    localStorage.setItem('rpc-urls:8453', JSON.stringify(['https://ok.example.com', 'http://bad.example.com', 5]))
    expect(getRpcUrls(8453)).toEqual(['https://ok.example.com'])
  })

  it('tells subscribers when it changes', () => {
    let calls = 0
    const stop = subscribeRpcConfig(() => { calls++ })
    const before = getRpcVersion()
    setRpcUrls(8453, ['https://one.example.com'])
    setRpcUrls(8453, [])
    stop()
    setRpcUrls(8453, ['https://one.example.com'])
    expect(calls).toBe(2)
    expect(getRpcVersion()).toBe(before + 3)
  })
})

describe('effectiveRpcUrls', () => {
  it('tries yours first, then the one from the environment, then the network public RPCs', () => {
    vi.stubEnv('VITE_RPC_8453', 'http://127.0.0.1:8546')
    setRpcUrls(8453, ['https://mine.example.com', 'https://mine2.example.com'])
    expect(effectiveRpcUrls(8453)).toEqual(['https://mine.example.com', 'https://mine2.example.com', 'http://127.0.0.1:8546', ...defaultRpcUrls(8453)])
  })

  it('is just the public RPCs when nothing is set, and never repeats an endpoint', () => {
    expect(effectiveRpcUrls(8453)).toEqual(defaultRpcUrls(8453))
    expect(defaultRpcUrls(8453).length).toBeGreaterThan(0)
    setRpcUrls(8453, [`${defaultRpcUrls(8453)[0]}/`])
    expect(effectiveRpcUrls(8453)).toHaveLength(defaultRpcUrls(8453).length)
  })

  it('ignores an environment value that is not a usable URL, and knows nothing about an unknown network', () => {
    vi.stubEnv('VITE_RPC_8453', 'not a url')
    expect(effectiveRpcUrls(8453)).toEqual(defaultRpcUrls(8453))
    expect(effectiveRpcUrls(999_999)).toEqual([])
  })
})

describe('maskRpcUrl', () => {
  it('hides the path and query, where API keys are', () => {
    expect(maskRpcUrl('https://base-mainnet.g.alchemy.com/v2/SECRETKEY')).toBe('https://base-mainnet.g.alchemy.com/…')
    expect(maskRpcUrl('https://rpc.example.com/?apikey=SECRET')).toBe('https://rpc.example.com/…')
    expect(maskRpcUrl('https://mainnet.base.org')).toBe('https://mainnet.base.org')
    expect(maskRpcUrl('not a url')).toBe('not a url')
  })
})
