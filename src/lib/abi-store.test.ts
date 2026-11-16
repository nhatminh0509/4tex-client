import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  abiNameTaken, bindAbi, boundAbiId, getAbiFingerprint, getAbiRecord, getAbiStoreVersion, listAbis, listBindings, loadAbi,
  loadAbiRecord, migrateLegacyAbis, parseAbiText, prettyAbiText, removeAbiRecord, saveAbiRecord, subscribeAbiStore, unbindAbi,
} from './abi-store'

const A = '0x00000000000000000000000000000000000000AA'
const B = '0x00000000000000000000000000000000000000bb'
const abiOf = (name: string) => parseAbiText(`[{"type":"function","name":"${name}","inputs":[]}]`).abi!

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
afterEach(() => vi.unstubAllGlobals())

describe('parseAbiText', () => {
  it('parses arrays and Foundry/Hardhat artifacts, and reports bad input', () => {
    expect(parseAbiText('[]').error).toMatch(/empty/)
    expect(parseAbiText('{"abi":[{"type":"error","name":"X","inputs":[]}]}').abi).toHaveLength(1)
    expect(parseAbiText('{"bytecode":"0x"}').error).toMatch(/Expected/)
    expect(parseAbiText('{').error).toMatch(/Invalid JSON/)
    expect(parseAbiText('null').error).toMatch(/Expected/)
    expect(parseAbiText('')).toEqual({})
  })

  it('rejects items decoding would trip over, and fills a missing function outputs', () => {
    expect(parseAbiText('[{"type":"function","name":"f"}]').error).toMatch(/item 0 has no "inputs"/)
    expect(parseAbiText('[{"type":"event","inputs":[]}]').error).toMatch(/no "name"/)
    expect(parseAbiText('[{"type":"error","name":"E","inputs":[{"name":"x"}]}]').error).toMatch(/input without a "type"/)
    expect(parseAbiText('[1]').error).toMatch(/not an object/)
    expect(parseAbiText('[{"type":"foo"}]').error).toMatch(/unknown "type"/)
    expect(parseAbiText('[{"type":"function","name":"f","inputs":[]}]').abi?.[0]).toMatchObject({ outputs: [] })
  })

  it('shows an ABI readable when editing and leaves text that does not parse alone', () => {
    expect(prettyAbiText(JSON.stringify(abiOf('f')))).toContain('\n')
    expect(prettyAbiText('{broken')).toBe('{broken')
  })
})

describe('the ABI library', () => {
  it('saves ABIs on their own, with a name and a stable id, ordered by name', () => {
    const b = saveAbiRecord({ name: ' Vault ', abi: abiOf('deposit') })
    const a = saveAbiRecord({ name: 'Bot', abi: abiOf('makeCalls') })
    expect(listAbis().map((r) => r.name)).toEqual(['Bot', 'Vault'])
    expect(getAbiRecord(a)).toMatchObject({ id: a, name: 'Bot' })
    expect(getAbiRecord(a)?.abi?.[0]).toMatchObject({ name: 'makeCalls' })
    expect(getAbiRecord('missing')).toBeUndefined()
    expect(b).not.toBe(a)
  })

  it('renames and replaces an ABI under the same id, so aliases keep working', () => {
    const id = saveAbiRecord({ name: 'Old name', abi: abiOf('a') })
    bindAbi(8453, A, id)
    saveAbiRecord({ id, name: 'New name', abi: abiOf('b') })
    expect(listAbis()).toHaveLength(1)
    expect(loadAbi(8453, A)?.[0]).toMatchObject({ name: 'b' })
    expect(loadAbiRecord(8453, A)?.name).toBe('New name')
  })

  it('compares names ignoring case and spaces, except for the ABI being edited', () => {
    const id = saveAbiRecord({ name: 'Bot Interface', abi: abiOf('a') })
    expect(abiNameTaken('  bot interface ')).toBe(true)
    expect(abiNameTaken('bot interface', id)).toBe(false)
    expect(abiNameTaken('Other')).toBe(false)
  })

  it('keeps an ABI saved before ids existed (stored under its name) working', () => {
    localStorage.setItem('abi-lib:pair%20swap', JSON.stringify({ name: 'Pair swap', abi: abiOf('swap') }))
    const [r] = listAbis()
    expect(r).toMatchObject({ id: 'pair%20swap', name: 'Pair swap' })
    expect(r.abi?.[0]).toMatchObject({ name: 'swap' })
    saveAbiRecord({ id: r.id, name: 'Pair swap v2', abi: abiOf('swap') })
    expect(listAbis().map((x) => x.name)).toEqual(['Pair swap v2'])
  })

  it('lists a damaged record under its key so it can still be removed', () => {
    localStorage.setItem('abi-lib:broken%20one', '{nope')
    const [r] = listAbis()
    expect(r).toMatchObject({ name: 'broken one' })
    expect(r.abi).toBeUndefined()
    expect(r.error).toBeDefined()
    removeAbiRecord(r.id)
    expect(listAbis()).toEqual([])
  })
})

describe('aliases', () => {
  it('lets one ABI serve many contracts, and a contract change its ABI', () => {
    const bot = saveAbiRecord({ name: 'Bot', abi: abiOf('makeCalls') })
    const vault = saveAbiRecord({ name: 'Vault', abi: abiOf('deposit') })
    bindAbi(8453, A, bot)
    bindAbi(8453, B, bot)
    bindAbi(1, A, vault)
    expect(listBindings().map((b) => [b.chainId, b.address.toLowerCase(), b.abiId === bot ? 'bot' : 'vault'])).toEqual([
      [1, A.toLowerCase(), 'vault'], [8453, A.toLowerCase(), 'bot'], [8453, B.toLowerCase(), 'bot'],
    ])
    expect(boundAbiId(8453, A.toLowerCase())).toBe(bot)
    expect(loadAbi(8453, B)?.[0]).toMatchObject({ name: 'makeCalls' })
    bindAbi(8453, B, vault)
    expect(loadAbi(8453, B)?.[0]).toMatchObject({ name: 'deposit' })
    expect(loadAbi(10, A)).toBeUndefined()
  })

  it('goes back to no ABI when the alias is removed, leaving the library alone', () => {
    const id = saveAbiRecord({ name: 'Bot', abi: abiOf('a') })
    bindAbi(8453, A, id)
    unbindAbi(8453, A)
    expect(loadAbi(8453, A)).toBeUndefined()
    expect(listAbis()).toHaveLength(1)
  })

  it('removes the aliases of an ABI that is deleted, and says how many', () => {
    const id = saveAbiRecord({ name: 'Bot', abi: abiOf('a') })
    const other = saveAbiRecord({ name: 'Other', abi: abiOf('b') })
    bindAbi(8453, A, id)
    bindAbi(8453, B, id)
    bindAbi(1, A, other)
    expect(removeAbiRecord(id)).toBe(2)
    expect(listBindings().map((b) => b.abiId)).toEqual([other])
    expect(loadAbi(8453, A)).toBeUndefined()
  })

  it('treats an alias to an ABI that no longer exists as no ABI', () => {
    bindAbi(8453, A, 'gone')
    expect(loadAbi(8453, A)).toBeUndefined()
    expect(listBindings()).toHaveLength(1)
  })
})

describe('change notification and fingerprint', () => {
  it('tells subscribers when an ABI or an alias changes', () => {
    let calls = 0
    const stop = subscribeAbiStore(() => { calls++ })
    const before = getAbiStoreVersion()
    const id = saveAbiRecord({ name: 'Bot', abi: abiOf('a') })
    bindAbi(8453, A, id)
    unbindAbi(8453, A)
    stop()
    removeAbiRecord(id)
    expect(calls).toBe(3)
    expect(getAbiStoreVersion()).toBe(before + 4)
  })

  it('has a fingerprint that follows the content, not the order or the number of saves', () => {
    const empty = getAbiFingerprint()
    const id = saveAbiRecord({ id: 'fixed', name: 'Bot', abi: abiOf('a') })
    const one = getAbiFingerprint()
    expect(one).not.toBe(empty)
    saveAbiRecord({ id, name: 'Bot', abi: abiOf('a') }) // the same again changes nothing
    expect(getAbiFingerprint()).toBe(one)
    bindAbi(8453, A, id)
    const aliased = getAbiFingerprint()
    expect(aliased).not.toBe(one)
    localStorage.setItem('unrelated', 'x')
    unbindAbi(1, A)
    expect(getAbiFingerprint()).toBe(aliased)
    unbindAbi(8453, A)
    expect(getAbiFingerprint()).toBe(one)
    removeAbiRecord(id)
    expect(getAbiFingerprint()).toBe(empty)
  })
})

describe('migrateLegacyAbis', () => {
  const name = (chainId: number, address: string) => `Contract ${address.slice(-2)} on ${chainId}`
  const text = (n: string) => JSON.stringify(abiOf(n))

  it('moves ABIs saved per contract into the library with an alias each, and removes the old keys', () => {
    localStorage.setItem(`abi:8453:${A.toLowerCase()}`, text('swap'))
    localStorage.setItem(`v4-hook-abi:1:${B.toLowerCase()}`, text('hook'))
    localStorage.setItem('unrelated', 'x')
    expect(migrateLegacyAbis(name)).toBe(2)
    expect(listAbis().map((r) => r.name)).toEqual(['Contract AA on 8453', 'Contract bb on 1'])
    expect(loadAbi(8453, A)?.[0]).toMatchObject({ name: 'swap' })
    expect(loadAbi(1, B)?.[0]).toMatchObject({ name: 'hook' })
    expect(Object.keys(localStorage).some((k) => k.startsWith('abi:') || k.startsWith('v4-hook-abi:'))).toBe(false)
    expect(localStorage.getItem('unrelated')).toBe('x')
  })

  it('gives contracts that saved the same ABI one library ABI, and makes names unique', () => {
    localStorage.setItem(`abi:8453:${A.toLowerCase()}`, text('swap'))
    localStorage.setItem(`abi:8453:${B.toLowerCase()}`, text('swap'))
    localStorage.setItem(`abi:1:${A.toLowerCase()}`, text('other'))
    saveAbiRecord({ name: 'same name', abi: abiOf('x') })
    migrateLegacyAbis(() => 'Same Name')
    // "same name" already exists (names ignore case), so the two migrated ABIs are numbered.
    expect(listAbis().map((r) => r.name).sort()).toEqual(['Same Name (2)', 'Same Name (3)', 'same name'])
    expect(boundAbiId(8453, A)).toBe(boundAbiId(8453, B))
    expect(boundAbiId(1, A)).not.toBe(boundAbiId(8453, A))
  })

  it('prefers the newer key over a legacy one for the same contract, and drops entries that do not parse', () => {
    localStorage.setItem(`v4-hook-abi:8453:${A.toLowerCase()}`, text('old'))
    localStorage.setItem(`abi:8453:${A.toLowerCase()}`, text('new'))
    localStorage.setItem(`abi:8453:${B.toLowerCase()}`, '[{"type":"function"')
    expect(migrateLegacyAbis(name)).toBe(1)
    expect(loadAbi(8453, A)?.[0]).toMatchObject({ name: 'new' })
    expect(loadAbi(8453, B)).toBeUndefined()
    expect(listAbis()).toHaveLength(1)
    expect(Object.keys(localStorage).some((k) => k.startsWith('abi:') || k.startsWith('v4-hook-abi:'))).toBe(false)
  })

  it('does nothing when there is nothing to move, and is safe to run again', () => {
    expect(migrateLegacyAbis(name)).toBe(0)
    localStorage.setItem(`abi:8453:${A.toLowerCase()}`, text('swap'))
    expect(migrateLegacyAbis(name)).toBe(1)
    expect(migrateLegacyAbis(name)).toBe(0)
    expect(listAbis()).toHaveLength(1)
  })
})
