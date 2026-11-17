import { idbKv, type KV } from '../idb-kv'
import type { ParsedSpec, SpecOperation } from './openapi'
import type { ApiRequest, Variables } from './request'

export type Collection = { id: string; name: string; requests: ApiRequest[] }
export type Environment = { id: string; name: string; variables: Variables }
export type HistoryEntry = {
  at: number
  request: ApiRequest
  environment?: string
  status?: number
  timeMs?: number
  error?: string
}

/** Everything the tool keeps in this browser. */
export type ApiState = {
  collections: Collection[]
  environments: Environment[]
  activeEnvironment?: string
  history: HistoryEntry[]
}

const STATE_KEY = 'api-tester:state'
const HISTORY_LIMIT = 50
const EXPORT_FORMAT = '4tex-api-tester'

export const emptyState = (): ApiState => ({ collections: [], environments: [], history: [] })

export const newId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Reads the saved state; anything unreadable or of another shape gives an empty state. */
export async function loadState(kv: KV = idbKv): Promise<ApiState> {
  try {
    const value = await kv.get(STATE_KEY)
    if (!value || typeof value !== 'object') return emptyState()
    const v = value as Partial<ApiState>
    return {
      collections: Array.isArray(v.collections) ? v.collections : [],
      environments: Array.isArray(v.environments) ? v.environments : [],
      activeEnvironment: typeof v.activeEnvironment === 'string' ? v.activeEnvironment : undefined,
      history: Array.isArray(v.history) ? v.history : [],
    }
  } catch {
    return emptyState()
  }
}

export async function saveState(state: ApiState, kv: KV = idbKv): Promise<void> {
  await kv.set(STATE_KEY, state)
}

export function addHistory(state: ApiState, entry: HistoryEntry): ApiState {
  return { ...state, history: [entry, ...state.history].slice(0, HISTORY_LIMIT) }
}

/** A request for one operation of an imported spec. Path parameters become `{{name}}` variables. */
export function requestFromOperation(op: SpecOperation): ApiRequest {
  const url = `{{baseUrl}}${op.path.replace(/\{([^}]+)\}/g, '{{$1}}')}`
  const headers = op.body === undefined ? [] : [{ key: 'Content-Type', value: 'application/json', enabled: true }]
  return {
    id: newId(),
    name: op.name,
    method: op.method,
    url,
    params: op.params.map((p) => ({ key: p.name, value: p.example, enabled: false })),
    headers,
    body: op.body ?? '',
    assertions: op.successStatus === undefined ? [] : [{ kind: 'status', status: op.successStatus }],
    extractions: [],
  }
}

/**
 * Turns an imported spec into a collection of requests and an environment that holds its base URL. The base URL
 * is the server the spec names, or else the address the spec was read from.
 */
export function collectionFromSpec(spec: ParsedSpec, specUrl: string): { collection: Collection; environment: Environment } {
  const baseUrl = spec.baseUrl ?? new URL(specUrl).origin
  return {
    collection: {
      id: newId(),
      name: spec.title,
      requests: spec.operations.map(requestFromOperation),
    },
    environment: { id: newId(), name: spec.title, variables: { baseUrl } },
  }
}

/** The file the tool exports: its collections and environments, not its history. */
export function exportState(state: ApiState): string {
  return JSON.stringify({ format: EXPORT_FORMAT, version: 1, collections: state.collections, environments: state.environments }, null, 2)
}

/** Adds the collections and environments of an exported file to the state, with new ids. */
export function importState(state: ApiState, text: string): ApiState {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('The file is not valid JSON.')
  }
  const d = data as { format?: unknown; collections?: unknown; environments?: unknown }
  if (!d || d.format !== EXPORT_FORMAT || !Array.isArray(d.collections) || !Array.isArray(d.environments)) {
    throw new Error('This file was not exported from the API test tool.')
  }
  const collections = (d.collections as Collection[]).map((c) => ({ ...c, id: newId() }))
  const environments = (d.environments as Environment[]).map((e) => ({ ...e, id: newId() }))
  return { ...state, collections: [...state.collections, ...collections], environments: [...state.environments, ...environments] }
}
