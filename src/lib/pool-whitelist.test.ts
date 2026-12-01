import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAddress, zeroAddress } from 'viem'
import type { PoolRef } from '../pools/pool-ref'
import type { PoolOp, PoolSheetRow } from './address-book-sheet'
import { toJson } from './json-bigint'

// The sheet, as an in-memory list the mocked transport reads and writes.
let sheet: PoolSheetRow[] = []
vi.mock('./address-book-sheet', async (orig) => ({
  ...(await orig<typeof import('./address-book-sheet')>()),
  sheetEnabled: true,
  fetchPoolWhitelist: vi.fn(async () => sheet),
  writePoolWhitelistOps: vi.fn(async (ops: PoolOp[]) => {
    for (const op of ops) {
      sheet = sheet.filter((r) => !(r.chainId === op.chainId && r.id === op.id))
      if (op.op === 'upsert') sheet.push({ chainId: op.chainId, id: op.id, hookData: op.hookData, meta: op.meta })
    }
    return sheet
  }),
}))
vi.mock('./sheet-token', () => ({ requestSheetToken: vi.fn(async () => 'token') }))

const {
  addPools, lastPoolWriteError, listPoolWhitelist, movePool, parsePoolInputs, parsePoolMeta, refreshPoolWhitelist, removePool,
  resetPoolWhitelistForTests, setPoolHookData,
} = await import('./pool-whitelist')
const { parsePoolWhitelist, writePoolWhitelistOps } = await import('./address-book-sheet')
const { requestSheetToken } = await import('./sheet-token')

const BASE = 8453
const WETH = getAddress('0x4200000000000000000000000000000000000006')
const USDC = getAddress('0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')
const V3 = getAddress('0xd0b53D9277642d899DF5C87A3966A349A798F224')
const V2 = getAddress('0x88A43bbDF9D098eEC7bCEda4e2494615dfD9bB9C')
const V4_ID = `0x${'ab'.repeat(32)}` as const

const t0 = { address: WETH, symbol: 'WETH', decimals: 18 }
const t1 = { address: USDC, symbol: 'USDC', decimals: 6 }
const v3: PoolRef = { version: 'v3', chainId: BASE, id: V3, fee: 500, tickSpacing: 10, token0: t0, token1: t1, source: 'v3 factory' }
const v2: PoolRef = { version: 'v2', chainId: BASE, id: V2, token0: t0, token1: t1, source: 'v2 factory' }
const v4: PoolRef = {
  version: 'v4', chainId: BASE, id: V4_ID, source: 'PositionManager',
  token0: { address: zeroAddress, symbol: 'ETH', decimals: 18 }, token1: t1,
  key: { currency0: zeroAddress, currency1: USDC, fee: 500, tickSpacing: 10, hooks: zeroAddress },
}

beforeEach(() => {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() { return data.size },
  })
  sheet = []
  resetPoolWhitelistForTests()
})
afterEach(() => vi.unstubAllGlobals())

describe('pool whitelist rows', () => {
  it('keeps the sheet rows of the right shape', () => {
    const rows = parsePoolWhitelist({
      pools: [
        { chainId: BASE, id: V3.toUpperCase().replace('0X', '0x'), hookData: '0xAB', meta: '{}' },
        { chainId: BASE, id: V4_ID, hookData: 'zz', meta: '{}' },
        { chainId: 0, id: V3, meta: '{}' },
        { chainId: BASE, id: '0x1234', meta: '{}' },
        { chainId: BASE, id: V2, meta: '' },
        null,
      ],
    })
    expect(rows).toEqual([
      { chainId: BASE, id: V3.toLowerCase(), hookData: '0xab', meta: '{}' },
      { chainId: BASE, id: V4_ID, hookData: '0x', meta: '{}' },
    ])
    expect(() => parsePoolWhitelist({ error: 'unknown action' })).toThrow('unknown action')
  })

  it('reads the pool kept in a row only when it matches the row', () => {
    expect(parsePoolMeta(JSON.parse(toJson(v3)), BASE, V3.toLowerCase())).toEqual(v3)
    expect(parsePoolMeta(JSON.parse(toJson(v4)), BASE, V4_ID)).toEqual(v4)
    expect(parsePoolMeta(JSON.parse(toJson(v3)), 1, V3)).toBeUndefined()
    expect(parsePoolMeta(JSON.parse(toJson(v3)), BASE, V2)).toBeUndefined()
    expect(parsePoolMeta({ ...v3, token0: { address: 'nope' } }, BASE, V3)).toBeUndefined()
    expect(parsePoolMeta({ ...v4, key: { ...v4.key, hooks: 1 } }, BASE, V4_ID)).toBeUndefined()
    expect(parsePoolMeta({ ...v2, version: 'v4' }, BASE, V2)).toBeUndefined()
  })
})

describe('pool whitelist store', () => {
  it('keeps local pools per network, with their hookData', async () => {
    await addPools(BASE, [{ ref: v3 }, { ref: v4, hookData: '0x01' }], 'local')
    expect(listPoolWhitelist(BASE).map((p) => [p.id, p.hookData, p.scope])).toEqual([[V3.toLowerCase(), '0x', 'local'], [V4_ID, '0x01', 'local']])
    expect(listPoolWhitelist(1)).toEqual([])
    await setPoolHookData(BASE, V4_ID, '0x02')
    resetPoolWhitelistForTests()
    expect(listPoolWhitelist(BASE).map((p) => p.hookData)).toEqual(['0x', '0x02'])
    await removePool(BASE, V3)
    expect(listPoolWhitelist(BASE).map((p) => p.id)).toEqual([V4_ID])
  })

  it('shares global pools through the sheet, and the global one wins over a local copy', async () => {
    await addPools(BASE, [{ ref: v2 }], 'local')
    await addPools(BASE, [{ ref: v2 }, { ref: v3 }], 'global')
    expect(listPoolWhitelist(BASE).map((p) => [p.id, p.scope])).toEqual([[V2.toLowerCase(), 'global'], [V3.toLowerCase(), 'global']])

    // Another browser reads the same sheet.
    resetPoolWhitelistForTests()
    await refreshPoolWhitelist()
    expect(listPoolWhitelist(BASE).map((p) => p.id)).toEqual([V2.toLowerCase(), V3.toLowerCase()])

    // A pool removed elsewhere is gone after the next read.
    sheet = sheet.filter((r) => r.id !== V2.toLowerCase())
    await refreshPoolWhitelist()
    expect(listPoolWhitelist(BASE).map((p) => p.id)).toEqual([V3.toLowerCase()])
  })

  it('drops sheet rows whose pool cannot be read', async () => {
    sheet = [{ chainId: BASE, id: V3.toLowerCase(), hookData: '0x', meta: '{nope' }, { chainId: BASE, id: V2.toLowerCase(), hookData: '0x', meta: toJson(v2) }]
    await refreshPoolWhitelist()
    expect(listPoolWhitelist(BASE).map((p) => p.id)).toEqual([V2.toLowerCase()])
  })

  it('moves a pool between this browser and the sheet', async () => {
    await addPools(BASE, [{ ref: v3, hookData: '0x01' }], 'local')
    await movePool(BASE, V3, 'global')
    expect(sheet.map((r) => [r.id, r.hookData])).toEqual([[V3.toLowerCase(), '0x01']])
    expect(listPoolWhitelist(BASE).map((p) => p.scope)).toEqual(['global'])
    await movePool(BASE, V3, 'local')
    expect(sheet).toEqual([])
    expect(listPoolWhitelist(BASE).map((p) => [p.scope, p.hookData])).toEqual([['local', '0x01']])
  })

  it('says why a shared change failed: no token, a wrong token, or an Apps Script from before the whitelist', async () => {
    vi.mocked(requestSheetToken).mockResolvedValueOnce(undefined)
    expect(await addPools(BASE, [{ ref: v3 }], 'global')).toBe(false)
    expect(lastPoolWriteError()).toBe('No sheet token was entered.')
    vi.mocked(writePoolWhitelistOps).mockRejectedValueOnce(new Error('unknown action'))
    expect(await addPools(BASE, [{ ref: v3 }], 'global')).toBe(false)
    expect(lastPoolWriteError()).toMatch(/older Apps Script/)
    vi.mocked(writePoolWhitelistOps).mockRejectedValueOnce(new Error('unauthorized'))
    expect(await addPools(BASE, [{ ref: v3 }], 'global')).toBe(false)
    expect(lastPoolWriteError()).toBe('The token is not correct.')
    expect(await addPools(BASE, [{ ref: v3 }], 'global')).toBe(true)
    expect(lastPoolWriteError()).toBeUndefined()
    expect(listPoolWhitelist(BASE).map((p) => p.scope)).toEqual(['global'])
  })

  it('still works when storage throws', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked') },
      setItem: () => { throw new Error('blocked') },
    })
    await addPools(BASE, [{ ref: v3 }], 'local')
    expect(listPoolWhitelist(BASE).map((p) => p.id)).toEqual([V3.toLowerCase()])
  })
})

describe('parsePoolInputs', () => {
  it('splits pasted text into distinct pool inputs and reports the rest', () => {
    const text = `${V3}\n${V4_ID}, ${V3.toLowerCase()}\n\n  0x1234 ; ${V2}`
    expect(parsePoolInputs(text)).toEqual({ inputs: [V3, V4_ID, V2], invalid: ['0x1234'] })
  })

  it('reads a pasted JavaScript or JSON array', () => {
    const other = `0x${'cd'.repeat(32)}`
    expect(parsePoolInputs(`[\n  '${V4_ID}',\n  '${other}'\n]`)).toEqual({ inputs: [V4_ID, other], invalid: [] })
    expect(parsePoolInputs(`["${V3}", "${V4_ID}"]`)).toEqual({ inputs: [V3, V4_ID], invalid: [] })
    expect(parsePoolInputs('[`0x1234`]')).toEqual({ inputs: [], invalid: ['0x1234'] })
  })
})
