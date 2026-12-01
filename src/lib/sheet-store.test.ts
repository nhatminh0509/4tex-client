import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Runs the Apps Script (scripts/address-book-sheet.gs) against an in-memory spreadsheet, and the app's sheet transport
// against that script, so the generic store and every kind of data the app keeps in it are checked end to end.

type Cell = string | number | Date
const sheets = new Map<string, Cell[][]>()
const TOKEN = 'secret'

function fakeSheet(name: string) {
  const grid = () => sheets.get(name)!
  const lastRow = () => {
    const g = grid()
    let n = g.length
    while (n > 0 && g[n - 1].every((v) => v === '')) n--
    return n
  }
  return {
    getLastRow: lastRow,
    getLastColumn: () => Math.max(0, ...grid().map((r) => {
      let n = r.length
      while (n > 0 && r[n - 1] === '') n--
      return n
    })),
    getMaxRows: () => Math.max(grid().length, 1),
    getMaxColumns: () => Math.max(1, ...grid().map((r) => r.length)),
    getRange: (row: number, col: number, rows: number, cols: number) => ({
      getValues: () => Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => grid()[row - 1 + i]?.[col - 1 + j] ?? '')),
      setValues: (values: Cell[][]) => values.forEach((line, i) => line.forEach((v, j) => {
        const g = grid()
        while (g.length < row + i) g.push([])
        g[row - 1 + i][col - 1 + j] = v
      })),
      clearContent: () => {
        for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) if (grid()[row - 1 + i]) grid()[row - 1 + i][col - 1 + j] = ''
      },
      setNumberFormat: () => undefined,
    }),
  }
}

const context = vm.createContext({
  SpreadsheetApp: {
    getActiveSpreadsheet: () => ({
      getSheetByName: (name: string) => (sheets.has(name) ? fakeSheet(name) : null),
      insertSheet: (name: string) => {
        sheets.set(name, [])
        return fakeSheet(name)
      },
    }),
  },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => (k === 'TOKEN' ? TOKEN : null) }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => undefined }) },
  ContentService: {
    MimeType: { JSON: 'json' },
    createTextOutput: (text: string) => ({ text, setMimeType() { return this } }),
  },
})
const scriptPath = fileURLToPath(new URL('../../scripts/address-book-sheet.gs', import.meta.url))
vm.runInContext(readFileSync(scriptPath, 'utf8'), context)
const doGet = context.doGet as (e: unknown) => { text: string }
const doPost = context.doPost as (e: unknown) => { text: string }

// The browser's fetch, answered by the script.
vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
  const out = init?.method === 'POST'
    ? doPost({ postData: { contents: init.body as string } })
    : doGet({ parameter: Object.fromEntries(new URL(url, 'https://sheet.test').searchParams) })
  return { ok: true, json: async () => JSON.parse(out.text) }
})
vi.stubEnv('VITE_ADDRESS_BOOK_SHEET_URL', 'https://sheet.test/exec')
afterAll(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const sheet = await import('./address-book-sheet')

const A = '0x00000000000000000000000000000000000000aa'
const B = '0x00000000000000000000000000000000000000bb'
const POOL = `0x${'ab'.repeat(32)}`
const post = (body: unknown) => JSON.parse(doPost({ postData: { contents: JSON.stringify(body) } }).text)
const get = (parameter: Record<string, string>) => JSON.parse(doGet({ parameter }).text)

beforeEach(() => sheets.clear())

describe('the generic store script', () => {
  it('lists tabs as rows keyed by the header, with a missing tab empty', () => {
    sheets.set('things', [['id', 'n'], ['a', 1], ['', ''], ['b', 2]])
    expect(get({ action: 'store_list', tabs: 'things,nothing,Bad-Name' })).toEqual({ tabs: { things: [{ id: 'a', n: 1 }, { id: 'b', n: 2 }], nothing: [] } })
    expect(get({ action: 'list' })).toEqual({ error: 'unknown action' })
  })

  it('needs the token to write', () => {
    expect(post({ token: 'wrong', action: 'store_write', ops: [] })).toEqual({ error: 'unauthorized' })
  })

  it('creates a tab, adds columns as rows bring them, replaces rows by key and deletes by match', () => {
    const upsert = (row: Record<string, unknown>) => ({ tab: 'things', op: 'upsert', key: ['chain', 'id'], row })
    post({ token: TOKEN, action: 'store_write', ops: [upsert({ chain: 1, id: 'a', v: 'x' }), upsert({ chain: 2, id: 'a', v: 'y' })] })
    const res = post({ token: TOKEN, action: 'store_write', ops: [upsert({ chain: 1, id: 'a', v: 'z', extra: 'e' })], tabs: ['other'] })
    expect(res.tabs.other).toEqual([])
    expect(res.tabs.things.map((r: Record<string, unknown>) => [r.chain, r.id, r.v, r.extra ?? ''])).toEqual([['1', 'a', 'z', 'e'], ['2', 'a', 'y', '']])
    expect(sheets.get('things')![0]).toEqual(['chain', 'id', 'v', 'updated_at', 'extra'])
    const after = post({ token: TOKEN, action: 'store_write', ops: [{ tab: 'things', op: 'delete', match: { id: 'a' } }] })
    expect(after.tabs.things).toEqual([])
    expect(sheets.has('other')).toBe(false)
  })

  it('leaves the sheet as it was when one change is bad', () => {
    sheets.set('things', [['id'], ['a']])
    const res = post({ token: TOKEN, action: 'store_write', ops: [{ tab: 'things', op: 'delete', match: { id: 'a' } }, { tab: 'things', op: 'upsert', key: ['id'], row: { id: { x: 1 } } }] })
    expect(res.error).toMatch(/text, a number or a boolean/)
    expect(sheets.get('things')).toEqual([['id'], ['a']])
  })
})

describe('the app data in the store', () => {
  it('reads the address book as the earlier script wrote it, and keeps every highlight on one address', async () => {
    sheets.set('address_book', [['address', 'label', 'slot', 'chains', 'updated_at'], [A, 'Treasury', 0, '1,8453', 'x'], [B, '', 1, 8453, 'x']])
    expect(await sheet.fetchRows()).toEqual([{ address: A, label: 'Treasury', slot: 0, chains: [1, 8453] }, { address: B, slot: 1, chains: [8453] }])
    const C = '0x00000000000000000000000000000000000000cc'
    const rows = await sheet.writeRows([{ address: C.toUpperCase().replace('0X', '0x'), label: ' New ', slot: 0 }, { address: B }], TOKEN)
    // Rows apply in order, as the earlier script did: when C takes a color, B still holds 1, so C gets 2.
    expect(rows).toEqual([{ address: A, label: 'Treasury', slot: 0, chains: [1, 8453] }, { address: C, label: 'New', slot: 2 }])
  })

  it('keeps the ABI library and its aliases, and drops the aliases of a deleted ABI', async () => {
    let snap = await sheet.writeAbiOps([
      { op: 'abi', id: 'pair', name: 'Pair', abi: [{ type: 'function', name: 'swap', inputs: [] }] },
      { op: 'bind', chainId: 8453, address: A.toUpperCase().replace('0X', '0x'), abiId: 'pair' },
      { op: 'bind', chainId: 1, address: B, abiId: 'pair' },
    ], TOKEN)
    expect(snap.abis.map((a) => [a.id, a.name, JSON.parse(a.abi)[0].name])).toEqual([['pair', 'Pair', 'swap']])
    expect(snap.bindings).toEqual([{ chainId: 8453, address: A, abiId: 'pair' }, { chainId: 1, address: B, abiId: 'pair' }])
    snap = await sheet.writeAbiOps([{ op: 'unbind', chainId: 1, address: B }], TOKEN)
    expect(snap.bindings).toEqual([{ chainId: 8453, address: A, abiId: 'pair' }])
    snap = await sheet.writeAbiOps([{ op: 'abi_delete', id: 'pair' }], TOKEN)
    expect(snap).toEqual({ abis: [], bindings: [] })
    expect(await sheet.fetchAbiSnapshot()).toEqual({ abis: [], bindings: [] })
    await expect(sheet.writeAbiOps([{ op: 'abi', id: 'big', name: 'Big', abi: 'x'.repeat(50_000) }], TOKEN)).rejects.toThrow(/too large/)
  })

  it('keeps the pool whitelist per network', async () => {
    let pools = await sheet.writePoolWhitelistOps([
      { op: 'upsert', chainId: 8453, id: POOL, hookData: '0xAB', meta: '{"m":1}' },
      { op: 'upsert', chainId: 1, id: POOL, hookData: '0x', meta: '{"m":2}' },
    ], TOKEN)
    expect(pools).toEqual([{ chainId: 8453, id: POOL, hookData: '0xab', meta: '{"m":1}' }, { chainId: 1, id: POOL, hookData: '0x', meta: '{"m":2}' }])
    pools = await sheet.writePoolWhitelistOps([{ op: 'remove', chainId: 8453, id: POOL }], TOKEN)
    expect(await sheet.fetchPoolWhitelist()).toEqual([{ chainId: 1, id: POOL, hookData: '0x', meta: '{"m":2}' }])
    expect(pools).toEqual(await sheet.fetchPoolWhitelist())
  })

  it('explains an answer from an outdated script and a wrong token', async () => {
    await expect(sheet.writePoolWhitelistOps([{ op: 'remove', chainId: 1, id: POOL }], 'wrong')).rejects.toThrow('unauthorized')
    expect(sheet.sheetErrorText(new Error('unknown action'))).toMatch(/older Apps Script/)
  })
})
