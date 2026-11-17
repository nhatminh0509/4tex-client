import { describe, expect, it } from 'vitest'
import { parseSpec } from './openapi'

const openapi3 = JSON.stringify({
  openapi: '3.0.3',
  info: { title: 'Pet Store' },
  servers: [{ url: '/api/v3' }],
  paths: {
    '/pet/{petId}': {
      parameters: [{ name: 'petId', in: 'path', required: true, schema: { type: 'integer' } }],
      get: {
        tags: ['pet'],
        summary: 'Find pet by ID',
        parameters: [{ name: 'verbose', in: 'query', schema: { type: 'boolean' } }],
        responses: { '200': { description: 'ok' }, '404': { description: 'nope' } },
      },
    },
    '/pet': {
      post: {
        tags: ['pet'],
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Pet' } } } },
        responses: { '200': { description: 'ok' } },
      },
    },
  },
  components: {
    schemas: {
      Pet: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          status: { type: 'string', enum: ['available', 'sold'] },
          tags: { type: 'array', items: { type: 'integer' } },
        },
      },
    },
  },
})

describe('parseSpec', () => {
  it('reads an OpenAPI 3 document: title, server, operations with tags and bodies', () => {
    const spec = parseSpec(openapi3, 'https://example.com/docs/openapi.json')
    expect(spec.title).toBe('Pet Store')
    expect(spec.baseUrl).toBe('https://example.com/api/v3')
    expect(spec.operations.map((o) => `${o.method} ${o.path}`)).toEqual(['GET /pet/{petId}', 'POST /pet'])
    expect(spec.operations[0]).toMatchObject({ tag: 'pet', name: 'Find pet by ID', successStatus: 200 })
    expect(spec.operations[0].params).toEqual([{ name: 'verbose', in: 'query', example: 'false' }])
  })

  it('builds a sample body from a referenced schema', () => {
    const post = parseSpec(openapi3).operations[1]
    expect(JSON.parse(post.body ?? '')).toEqual({ name: 'string', status: 'available', tags: [0] })
  })

  it('reads a Swagger 2 document with a body parameter and a host', () => {
    const swagger = JSON.stringify({
      swagger: '2.0',
      info: { title: 'Old API' },
      host: 'api.example.com',
      basePath: '/v1',
      schemes: ['https'],
      paths: {
        '/items': {
          post: {
            parameters: [{ name: 'item', in: 'body', schema: { $ref: '#/definitions/Item' } }],
            responses: { '201': { description: 'created' } },
          },
        },
      },
      definitions: { Item: { type: 'object', properties: { id: { type: 'string', example: 'abc' } } } },
    })
    const spec = parseSpec(swagger)
    expect(spec.baseUrl).toBe('https://api.example.com/v1')
    expect(spec.operations[0]).toMatchObject({ method: 'POST', tag: 'Other', successStatus: 201 })
    expect(JSON.parse(spec.operations[0].body ?? '')).toEqual({ id: 'abc' })
  })

  it('reads YAML as well as JSON', () => {
    const yaml = [
      'openapi: 3.1.0',
      'info:',
      '  title: YAML API',
      'paths:',
      '  /health:',
      '    get:',
      '      responses:',
      '        "200":',
      '          description: ok',
    ].join('\n')
    const spec = parseSpec(yaml)
    expect(spec.title).toBe('YAML API')
    expect(spec.operations).toEqual([expect.objectContaining({ method: 'GET', path: '/health', successStatus: 200 })])
  })

  it('rejects a document that is neither OpenAPI 3 nor Swagger 2', () => {
    expect(() => parseSpec('{"info":{"title":"x"},"paths":{}}')).toThrow('Not an OpenAPI 3.x or Swagger 2.0 document.')
    expect(() => parseSpec('just text: [')).toThrow(/Not valid JSON or YAML/)
  })
})
