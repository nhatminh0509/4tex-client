import { describe, expect, it } from 'vitest'
import { extractValues, readPath, runAssertions } from './checks'
import type { SentResponse } from './request'

const response = (body: string, status = 200, timeMs = 120): SentResponse => ({
  status, statusText: '', headers: [], body, timeMs, size: body.length,
})

describe('readPath', () => {
  const json = { data: { items: [{ id: 'a' }, { id: 'b' }] }, token: 'xyz', flag: false, nothing: null }

  it('reads nested keys and array indexes', () => {
    expect(readPath(json, '$.data.items[1].id')).toEqual({ found: true, value: 'b' })
    expect(readPath(json, '$')).toEqual({ found: true, value: json })
    expect(readPath(json, '$.flag')).toEqual({ found: true, value: false })
  })

  it('reports a missing step, a path without $, and a key on a non-object', () => {
    expect(readPath(json, '$.data.nope').found).toBe(false)
    expect(readPath(json, '$.token.x').found).toBe(false)
    expect(readPath(json, 'token').found).toBe(false)
    expect(readPath(json, '$.data.items[5]').found).toBe(false)
  })
})

describe('runAssertions', () => {
  it('checks the status, the time, and JSON fields', () => {
    const results = runAssertions(response('{"token":"xyz","n":3}', 200, 120), [
      { kind: 'status', status: 200 },
      { kind: 'max-time', ms: 100 },
      { kind: 'exists', path: '$.token' },
      { kind: 'equals', path: '$.token', value: 'xyz' },
      { kind: 'equals', path: '$.n', value: '3' },
    ])
    expect(results.map((r) => r.pass)).toEqual([true, false, true, true, true])
  })

  it('fails JSON checks cleanly when the body is not JSON', () => {
    const [result] = runAssertions(response('<html>'), [{ kind: 'exists', path: '$.a' }])
    expect(result).toMatchObject({ pass: false, detail: 'The body is not JSON' })
  })
})

describe('extractValues', () => {
  it('stores strings as they are and other values as JSON', () => {
    const r = response('{"token":"xyz","user":{"id":7}}')
    expect(extractValues(r, [
      { variable: 'token', path: '$.token' },
      { variable: 'userJson', path: '$.user' },
      { variable: 'gone', path: '$.missing' },
    ])).toEqual({ values: { token: 'xyz', userJson: '{"id":7}' }, missing: ['gone'] })
  })
})
