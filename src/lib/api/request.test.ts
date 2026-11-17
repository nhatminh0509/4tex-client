import { describe, expect, it } from 'vitest'
import { buildRequest, interpolate, PROXY_PATH, sendRequest, type ApiRequest } from './request'

const base: ApiRequest = {
  id: 'r1',
  name: 'Get pet',
  method: 'GET',
  url: '{{baseUrl}}/pet/{{petId}}',
  params: [
    { key: 'verbose', value: 'true', enabled: true },
    { key: 'skip', value: '1', enabled: false },
  ],
  headers: [{ key: 'Authorization', value: 'Bearer {{token}}', enabled: true }],
  body: '',
  assertions: [],
  extractions: [],
}

describe('interpolate', () => {
  it('replaces known variables and lists the unknown ones once', () => {
    expect(interpolate('{{a}}/{{ b }}/{{a}}/{{c}}', { a: '1', b: '2' })).toEqual({ text: '1/2/1/{{c}}', missing: ['c'] })
  })
})

describe('buildRequest', () => {
  it('fills variables, appends enabled parameters and reports missing variables', () => {
    const built = buildRequest(base, { baseUrl: 'https://x.test', petId: '7', token: 'abc' })
    expect(built.url).toBe('https://x.test/pet/7?verbose=true')
    expect(built.headers).toEqual({ Authorization: 'Bearer abc' })
    expect(built.missing).toEqual([])
    expect(built.body).toBeUndefined()
  })

  it('keeps the variable that has no value and reports it', () => {
    const built = buildRequest(base, { baseUrl: 'https://x.test' })
    expect(built.url).toBe('https://x.test/pet/{{petId}}?verbose=true')
    expect(built.missing).toEqual(['petId', 'token'])
  })

  it('sends a body only for methods that carry one', () => {
    const post = buildRequest({ ...base, method: 'POST', body: '{"id":"{{petId}}"}' }, { baseUrl: 'u', petId: '3', token: '' })
    expect(post.body).toBe('{"id":"3"}')
    const get = buildRequest({ ...base, body: 'ignored' }, { baseUrl: 'u', petId: '3', token: '' })
    expect(get.body).toBeUndefined()
  })
})

describe('sendRequest', () => {
  const built = { method: 'GET', url: 'https://x.test/a?b=1', headers: { Accept: 'application/json' }, missing: [] }

  it('calls the URL directly without the proxy', async () => {
    const calls: string[] = []
    const fetchImpl = (async (url: string) => {
      calls.push(url)
      return new Response('{"ok":true}', { status: 200, statusText: 'OK', headers: { 'content-type': 'application/json' } })
    }) as typeof fetch
    const res = await sendRequest(built, { proxy: false }, fetchImpl)
    expect(calls).toEqual(['https://x.test/a?b=1'])
    expect(res.status).toBe(200)
    expect(res.body).toBe('{"ok":true}')
    expect(res.headers).toContainEqual(['content-type', 'application/json'])
  })

  it('routes the call through the dev proxy when asked', async () => {
    const calls: string[] = []
    const fetchImpl = (async (url: string) => {
      calls.push(url)
      return new Response(null, { status: 204 })
    }) as typeof fetch
    await sendRequest(built, { proxy: true }, fetchImpl)
    expect(calls).toEqual([`${PROXY_PATH}?url=${encodeURIComponent('https://x.test/a?b=1')}`])
  })

  it('explains a failed call that never got a response', async () => {
    const fetchImpl = (async () => { throw new TypeError('Failed to fetch') }) as typeof fetch
    await expect(sendRequest(built, { proxy: false }, fetchImpl)).rejects.toThrow(/npm run dev/)
  })
})
