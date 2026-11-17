import { describe, expect, it } from 'vitest'
import { addHistory, collectionFromSpec, emptyState, exportState, importState, loadState, saveState } from './store'
import { parseSpec } from './openapi'
import type { KV } from '../idb-kv'

const memoryKv = (): KV & { data: Map<string, unknown> } => {
  const data = new Map<string, unknown>()
  return {
    data,
    get: async (key) => data.get(key),
    set: async (key, value) => { data.set(key, value) },
  }
}

const spec = parseSpec(JSON.stringify({
  openapi: '3.0.0',
  info: { title: 'Shop' },
  paths: { '/items/{id}': { get: { tags: ['items'], responses: { '200': { description: 'ok' } } } } },
}))

describe('collectionFromSpec', () => {
  it('makes one request per operation, with the base URL as a variable', () => {
    const { collection, environment } = collectionFromSpec(spec, 'https://shop.test/openapi.json')
    expect(collection.name).toBe('Shop')
    expect(collection.requests[0]).toMatchObject({
      method: 'GET',
      url: '{{baseUrl}}/items/{{id}}',
      assertions: [{ kind: 'status', status: 200 }],
    })
    expect(environment.variables).toEqual({ baseUrl: 'https://shop.test' })
  })
})

describe('saved state', () => {
  it('round-trips through the store and starts empty when nothing is saved', async () => {
    const kv = memoryKv()
    expect(await loadState(kv)).toEqual(emptyState())
    const state = addHistory(emptyState(), { at: 1, request: collectionFromSpec(spec, 'https://a.test/x').collection.requests[0] })
    await saveState(state, kv)
    expect(await loadState(kv)).toEqual(state)
  })

  it('keeps only the newest 50 history entries', () => {
    const request = collectionFromSpec(spec, 'https://a.test/x').collection.requests[0]
    let state = emptyState()
    for (let i = 0; i < 60; i++) state = addHistory(state, { at: i, request })
    expect(state.history).toHaveLength(50)
    expect(state.history[0].at).toBe(59)
  })
})

describe('export and import', () => {
  it('imports a file with new ids and keeps the existing data', () => {
    const { collection, environment } = collectionFromSpec(spec, 'https://a.test/x')
    const exported = exportState({ ...emptyState(), collections: [collection], environments: [environment] })
    const imported = importState(emptyState(), exported)
    expect(imported.collections).toHaveLength(1)
    expect(imported.collections[0].id).not.toBe(collection.id)
    expect(imported.collections[0].requests).toEqual(collection.requests)
    const twice = importState(imported, exported)
    expect(twice.environments).toHaveLength(2)
  })

  it('rejects a file that was not exported by this tool', () => {
    expect(() => importState(emptyState(), '{"collections":[]}')).toThrow('This file was not exported from the API test tool.')
    expect(() => importState(emptyState(), 'nope')).toThrow('The file is not valid JSON.')
  })
})
