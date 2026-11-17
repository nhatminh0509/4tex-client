import { parse as parseYaml } from 'yaml'

/** One request an OpenAPI or Swagger document describes. Path parameters appear in `path` as `{name}`. */
export type SpecOperation = {
  method: string
  path: string
  name: string
  tag: string
  /** Query and header parameter names the operation declares, with the example they carry. */
  params: { name: string; in: 'query' | 'header'; example: string }[]
  /** A JSON request body, as the spec's example or a sample built from its schema. */
  body?: string
  /** The first 2xx status the operation declares, when it declares one. */
  successStatus?: number
}

export type ParsedSpec = {
  title: string
  /** The server the paths are relative to, when the spec names one. */
  baseUrl?: string
  operations: SpecOperation[]
}

const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'] as const
const MAX_DEPTH = 6

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Reads a document written as JSON or YAML. */
export function readDocument(text: string): Json {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    try {
      value = parseYaml(text)
    } catch (e) {
      throw new Error(`Not valid JSON or YAML: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  if (!isObject(value)) throw new Error('The document is not an object.')
  return value
}

/**
 * Reads an OpenAPI 3.x or Swagger 2.0 document. A relative server URL is resolved against `specUrl`, the
 * address the document was fetched from.
 */
export function parseSpec(text: string, specUrl?: string): ParsedSpec {
  const doc = readDocument(text)
  const info = isObject(doc.info) ? doc.info : {}
  const title = typeof info.title === 'string' && info.title ? info.title : 'API'
  const isSwagger2 = typeof doc.swagger === 'string' && doc.swagger.startsWith('2')
  const isOpenApi3 = typeof doc.openapi === 'string' && doc.openapi.startsWith('3')
  if (!isSwagger2 && !isOpenApi3) throw new Error('Not an OpenAPI 3.x or Swagger 2.0 document.')

  const root = doc
  const paths = isObject(doc.paths) ? doc.paths : {}
  const operations: SpecOperation[] = []
  for (const [path, rawItem] of Object.entries(paths)) {
    if (!isObject(rawItem)) continue
    const shared = Array.isArray(rawItem.parameters) ? rawItem.parameters : []
    for (const method of METHODS) {
      const op = rawItem[method]
      if (!isObject(op)) continue
      operations.push(readOperation(root, isSwagger2, method, path, op, shared))
    }
  }

  return { title, baseUrl: serverUrl(doc, isSwagger2, specUrl), operations }
}

function readOperation(
  root: Json, isSwagger2: boolean, method: string, path: string, op: Json, shared: unknown[],
): SpecOperation {
  const tags = Array.isArray(op.tags) ? op.tags.filter((t): t is string => typeof t === 'string') : []
  const summary = typeof op.summary === 'string' && op.summary.trim() ? op.summary.trim() : undefined
  const params: SpecOperation['params'] = []
  let body: string | undefined
  const declared = [...shared, ...(Array.isArray(op.parameters) ? op.parameters : [])]

  for (const raw of declared) {
    const param = resolveRef(root, raw)
    if (!param || typeof param.name !== 'string') continue
    if (param.in === 'body' && isSwagger2) {
      body = sampleJson(root, param.schema, 0)
    } else if (param.in === 'query' || param.in === 'header') {
      const example = param.example ?? (isObject(param.schema) ? sampleValue(root, param.schema, 0) : undefined)
      params.push({ name: param.name, in: param.in, example: example === undefined ? '' : String(example) })
    }
  }

  if (!isSwagger2 && isObject(op.requestBody)) {
    const reqBody = resolveRef(root, op.requestBody)
    const content = reqBody && isObject(reqBody.content) ? reqBody.content : undefined
    const media = content && (content['application/json'] ?? Object.values(content)[0])
    if (isObject(media)) body = exampleOf(root, media)
  }

  const responses = isObject(op.responses) ? op.responses : {}
  const success = Object.keys(responses).map(Number).find((code) => code >= 200 && code < 300)

  const tag = tags[0] ?? 'Other'
  return {
    method: method.toUpperCase(),
    path,
    name: summary ?? `${method.toUpperCase()} ${path}`,
    tag,
    params,
    body,
    successStatus: success,
  }
}

function exampleOf(root: Json, media: Json): string | undefined {
  if (media.example !== undefined) return JSON.stringify(media.example, null, 2)
  if (isObject(media.examples)) {
    const first = Object.values(media.examples).map((e) => resolveRef(root, e)).find((e) => e && e.value !== undefined)
    if (first) return JSON.stringify(first.value, null, 2)
  }
  return media.schema === undefined ? undefined : sampleJson(root, media.schema, 0)
}

function sampleJson(root: Json, schema: unknown, depth: number): string {
  return JSON.stringify(sampleValue(root, schema, depth), null, 2)
}

/** A value shaped like the schema: its example or default when it has one, otherwise a placeholder per type. */
function sampleValue(root: Json, rawSchema: unknown, depth: number): unknown {
  const schema = resolveRef(root, rawSchema)
  if (!schema || depth > MAX_DEPTH) return null
  if (schema.example !== undefined) return schema.example
  if (schema.default !== undefined) return schema.default
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0]
  const type = typeof schema.type === 'string' ? schema.type : isObject(schema.properties) ? 'object' : undefined
  if (type === 'object' || isObject(schema.properties)) {
    const out: Json = {}
    for (const [key, prop] of Object.entries(isObject(schema.properties) ? schema.properties : {})) {
      out[key] = sampleValue(root, prop, depth + 1)
    }
    return out
  }
  if (type === 'array') return [sampleValue(root, schema.items, depth + 1)]
  if (type === 'integer' || type === 'number') return 0
  if (type === 'boolean') return false
  return 'string'
}

/** Follows a local `$ref` such as `#/components/schemas/Pet` or `#/definitions/Pet`. Other refs are left as they are. */
function resolveRef(root: Json, node: unknown, seen = 0): Json | undefined {
  if (!isObject(node)) return undefined
  if (typeof node.$ref !== 'string' || !node.$ref.startsWith('#/') || seen > 20) return node
  let target: unknown = root
  for (const part of node.$ref.slice(2).split('/')) {
    if (!isObject(target)) return undefined
    target = target[part.replace(/~1/g, '/').replace(/~0/g, '~')]
  }
  return resolveRef(root, target, seen + 1)
}

function serverUrl(doc: Json, isSwagger2: boolean, specUrl?: string): string | undefined {
  let raw: string | undefined
  if (isSwagger2) {
    if (typeof doc.host === 'string') {
      const scheme = Array.isArray(doc.schemes) && typeof doc.schemes[0] === 'string' ? doc.schemes[0] : 'https'
      raw = `${scheme}://${doc.host}${typeof doc.basePath === 'string' ? doc.basePath : ''}`
    }
  } else if (Array.isArray(doc.servers) && isObject(doc.servers[0]) && typeof doc.servers[0].url === 'string') {
    raw = doc.servers[0].url
  }
  if (!raw) return undefined
  try {
    return new URL(raw, specUrl).href.replace(/\/$/, '')
  } catch {
    return raw
  }
}
