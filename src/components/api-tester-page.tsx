import { useEffect, useMemo, useState } from 'react'
import { parseSpec } from '../lib/api/openapi'
import { extractValues, runAssertions, type CheckResult } from '../lib/api/checks'
import {
  buildRequest, METHODS, PROXY_PATH, sendRequest, type ApiRequest, type Assertion, type Extraction, type KeyValue,
  type SentResponse, type Variables,
} from '../lib/api/request'
import {
  addHistory, collectionFromSpec, emptyState, exportState, importState, loadState, newId, saveState,
  type ApiState, type Collection, type Environment,
} from '../lib/api/store'
import { Icon } from './ui'

/** The dev server forwards requests; a production build calls the API directly, so CORS applies there. */
const USE_PROXY = import.meta.env.DEV

const blankRequest = (): ApiRequest => ({
  id: newId(), name: '', method: 'GET', url: '{{baseUrl}}/', params: [], headers: [], body: '', assertions: [], extractions: [],
})

type Result = {
  response?: SentResponse
  error?: string
  checks: CheckResult[]
  notes: string[]
}

type Tab = 'params' | 'headers' | 'body' | 'assertions' | 'extract'
const TABS: { id: Tab; label: string }[] = [
  { id: 'params', label: 'Params' },
  { id: 'headers', label: 'Headers' },
  { id: 'body', label: 'Body' },
  { id: 'assertions', label: 'Assertions' },
  { id: 'extract', label: 'Extract' },
]

/** Reads an OpenAPI or Swagger document from a link and turns it into a collection and an environment. */
async function fetchSpec(url: string): Promise<string> {
  const target = USE_PROXY ? `${PROXY_PATH}?url=${encodeURIComponent(url)}` : url
  let res: Response
  try {
    res = await fetch(target)
  } catch (e) {
    throw new Error(`Could not fetch the link (${e instanceof Error ? e.message : String(e)}). ${USE_PROXY ? '' : 'The server may not allow requests from this page.'}`.trim())
  }
  if (!res.ok) throw new Error(`The link answered ${res.status} ${res.statusText}.`)
  return res.text()
}

/** The API test tool: import a Swagger or OpenAPI link, send requests, keep environments, collections and history. */
export function ApiTesterPage() {
  const [state, setState] = useState<ApiState>(emptyState)
  const [loaded, setLoaded] = useState(false)
  const [draft, setDraft] = useState<ApiRequest>(blankRequest)
  const [origin, setOrigin] = useState<{ collectionId: string; requestId: string }>()
  const [tab, setTab] = useState<Tab>('params')
  const [result, setResult] = useState<Result>()
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState<string>()

  useEffect(() => {
    loadState().then((s) => { setState(s); setLoaded(true) })
  }, [])
  useEffect(() => {
    if (loaded) saveState(state).catch(() => setNotice('Could not save to this browser. Export your data to keep it.'))
  }, [state, loaded])

  const active = state.environments.find((e) => e.id === state.activeEnvironment)
  const variables: Variables = active?.variables ?? {}

  const openRequest = (collection: Collection, request: ApiRequest) => {
    setDraft(structuredClone(request))
    setOrigin({ collectionId: collection.id, requestId: request.id })
    setResult(undefined)
  }

  const saveDraft = () => {
    const name = draft.name.trim() || `${draft.method} ${draft.url}`
    const request: ApiRequest = { ...structuredClone(draft), name }
    if (origin) {
      setState((s) => ({
        ...s,
        collections: s.collections.map((c) => (c.id !== origin.collectionId ? c : {
          ...c, requests: c.requests.map((r) => (r.id === origin.requestId ? request : r)),
        })),
      }))
    } else {
      // A new request goes to the first collection, or to a new one when there is none.
      const saved: ApiRequest = { ...request, id: newId() }
      const target = state.collections[0]
      const collection: Collection = target ?? { id: newId(), name: 'Saved requests', requests: [] }
      setState((s) => ({
        ...s,
        collections: target
          ? s.collections.map((c) => (c.id === target.id ? { ...c, requests: [...c.requests, saved] } : c))
          : [...s.collections, { ...collection, requests: [saved] }],
      }))
      setOrigin({ collectionId: collection.id, requestId: saved.id })
    }
    setDraft((d) => ({ ...d, name }))
    setNotice('Request saved.')
  }

  const send = async () => {
    const built = buildRequest(draft, variables)
    if (built.missing.length) {
      setResult({ error: `Missing variables: ${built.missing.join(', ')}. Add them to the active environment.`, checks: [], notes: [] })
      return
    }
    setSending(true)
    setResult(undefined)
    try {
      const response = await sendRequest(built, { proxy: USE_PROXY })
      const checks = runAssertions(response, draft.assertions)
      const notes: string[] = []
      const { values, missing } = extractValues(response, draft.extractions)
      if (Object.keys(values).length) {
        if (!active) notes.push('Select an environment to store the extracted values.')
        else {
          setState((s) => ({
            ...s,
            environments: s.environments.map((e) => (e.id === active.id ? { ...e, variables: { ...e.variables, ...values } } : e)),
          }))
          notes.push(`Stored ${Object.keys(values).join(', ')} in ${active.name}.`)
        }
      }
      if (missing.length) notes.push(`Not found in the response: ${missing.join(', ')}.`)
      setResult({ response, checks, notes })
      setState((s) => addHistory(s, { at: Date.now(), request: draft, environment: active?.name, status: response.status, timeMs: response.timeMs }))
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      setResult({ error, checks: [], notes: [] })
      setState((s) => addHistory(s, { at: Date.now(), request: draft, environment: active?.name, error }))
    } finally {
      setSending(false)
    }
  }

  const importLink = async (url: string) => {
    const specUrl = url.trim()
    const parsed = parseSpec(await fetchSpec(specUrl), specUrl)
    const { collection, environment } = collectionFromSpec(parsed, specUrl)
    setState((s) => ({
      ...s,
      collections: [...s.collections, collection],
      environments: [...s.environments, environment],
      activeEnvironment: environment.id,
    }))
    return `Imported ${collection.requests.length} requests from ${parsed.title}.`
  }

  return (
    <>
      <div className="intro">
        <h1>API test</h1>
        <p className="muted">Import an OpenAPI or Swagger link, then send its requests. Variables like {'{{baseUrl}}'} come from the active environment.</p>
      </div>

      {notice && <div className="card cluster" role="status">{notice}</div>}

      <ImportCard onImport={importLink} onNotice={setNotice} />

      <EnvironmentCard
        environments={state.environments}
        activeId={state.activeEnvironment}
        onActive={(id) => setState((s) => ({ ...s, activeEnvironment: id }))}
        onChange={(envs) => setState((s) => ({ ...s, environments: envs }))}
      />

      <div className="api-layout">
        <CollectionsCard
          collections={state.collections}
          activeRequestId={origin?.requestId}
          onOpen={openRequest}
          onDeleteRequest={(collectionId, requestId) => setState((s) => ({
            ...s,
            collections: s.collections.map((c) => (c.id !== collectionId ? c : { ...c, requests: c.requests.filter((r) => r.id !== requestId) })),
          }))}
          onDeleteCollection={(id) => setState((s) => ({ ...s, collections: s.collections.filter((c) => c.id !== id) }))}
          onExport={() => downloadText('4tex-api-tests.json', exportState(state))}
          onImportFile={async (file) => {
            const next = importState(state, await file.text())
            setState(next)
            setNotice('Collections and environments imported.')
          }}
        />

        <section className="card card-raised stack" aria-label="Request">
          <div className="cluster">
            <select className="input" aria-label="Method" value={draft.method} style={{ width: 'auto' }} onChange={(e) => setDraft({ ...draft, method: e.target.value })}>
              {METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
            <input className="input mono" style={{ flex: 1, minWidth: 200 }} aria-label="URL" value={draft.url} placeholder="{{baseUrl}}/path" onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
            <button className="btn btn-accent" onClick={send} disabled={sending || !draft.url.trim()}>
              {sending ? 'Sending' : 'Send'}
            </button>
          </div>
          <div className="cluster">
            <input className="input" style={{ flex: 1 }} aria-label="Request name" placeholder="Name this request" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <button className="btn btn-outline btn-sm" onClick={saveDraft}>{origin ? 'Save' : 'Save to collection'}</button>
            <button className="btn btn-ghost btn-sm" onClick={() => { setDraft(blankRequest()); setOrigin(undefined); setResult(undefined) }}>New</button>
          </div>

          <div className="segmented segmented-sm" role="tablist" aria-label="Request parts">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} aria-pressed={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
            ))}
          </div>

          {tab === 'params' && (
            <KeyValueEditor rows={draft.params} keyLabel="Query parameter" valueLabel="Value" onChange={(params) => setDraft({ ...draft, params })} />
          )}
          {tab === 'headers' && (
            <KeyValueEditor rows={draft.headers} keyLabel="Header" valueLabel="Value" onChange={(headers) => setDraft({ ...draft, headers })} />
          )}
          {tab === 'body' && (
            <textarea className="input mono" rows={10} spellCheck={false} aria-label="Request body" value={draft.body} placeholder="Request body, for example JSON" onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          )}
          {tab === 'assertions' && (
            <AssertionEditor rows={draft.assertions} onChange={(assertions) => setDraft({ ...draft, assertions })} />
          )}
          {tab === 'extract' && (
            <ExtractEditor rows={draft.extractions} onChange={(extractions) => setDraft({ ...draft, extractions })} />
          )}
        </section>
      </div>

      <ResponseCard result={result} sending={sending} />

      <HistoryCard history={state.history} onOpen={(request) => { setDraft(structuredClone(request)); setOrigin(undefined); setResult(undefined) }} />
    </>
  )
}

function ImportCard({ onImport, onNotice }: { onImport: (url: string) => Promise<string>; onNotice: (text: string) => void }) {
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const run = async () => {
    setBusy(true)
    setError(undefined)
    try {
      onNotice(await onImport(url))
      setUrl('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="card card-raised stack" aria-label="Import">
      <div className="field">
        <label className="field-label" htmlFor="api-spec-url">Swagger or OpenAPI link</label>
        <div className="cluster">
          <input id="api-spec-url" className="input mono" style={{ flex: 1, minWidth: 200 }} placeholder="https://petstore3.swagger.io/api/v3/openapi.json" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && url.trim()) run() }} />
          <button className="btn btn-accent" onClick={run} disabled={busy || !url.trim()}>{busy ? 'Importing' : 'Import'}</button>
        </div>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </section>
  )
}

function EnvironmentCard({
  environments, activeId, onActive, onChange,
}: { environments: Environment[]; activeId?: string; onActive: (id?: string) => void; onChange: (envs: Environment[]) => void }) {
  const active = environments.find((e) => e.id === activeId)
  return (
    <section className="card card-raised stack" aria-label="Environment">
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <div className="cluster">
          <label className="field-label" htmlFor="api-env">Environment</label>
          <select id="api-env" className="input" value={activeId ?? ''} onChange={(e) => onActive(e.target.value || undefined)}>
            <option value="">No environment</option>
            {environments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </div>
        <button className="btn btn-outline btn-sm" onClick={() => {
          const env: Environment = { id: newId(), name: `Environment ${environments.length + 1}`, variables: {} }
          onChange([...environments, env])
          onActive(env.id)
        }}>New environment</button>
      </div>
      {active && (
        <>
          <div className="cluster">
            <input className="input" aria-label="Environment name" value={active.name} onChange={(e) => onChange(environments.map((x) => (x.id === active.id ? { ...x, name: e.target.value } : x)))} />
            <button className="btn btn-ghost btn-sm" onClick={() => { onChange(environments.filter((x) => x.id !== active.id)); onActive(undefined) }}>Delete</button>
          </div>
          <KeyValueEditor
            rows={Object.entries(active.variables).map(([key, value]) => ({ key, value, enabled: true }))}
            keyLabel="Variable"
            valueLabel="Value"
            onChange={(rows) => onChange(environments.map((x) => (x.id === active.id ? { ...x, variables: toVariables(rows) } : x)))}
          />
        </>
      )}
    </section>
  )
}

function toVariables(rows: KeyValue[]): Variables {
  const out: Variables = {}
  for (const r of rows) if (r.enabled && r.key.trim()) out[r.key.trim()] = r.value
  return out
}

function CollectionsCard({
  collections, activeRequestId, onOpen, onDeleteRequest, onDeleteCollection, onExport, onImportFile,
}: {
  collections: Collection[]
  activeRequestId?: string
  onOpen: (collection: Collection, request: ApiRequest) => void
  onDeleteRequest: (collectionId: string, requestId: string) => void
  onDeleteCollection: (id: string) => void
  onExport: () => void
  onImportFile: (file: File) => Promise<void>
}) {
  const [error, setError] = useState<string>()
  return (
    <section className="card card-raised stack" aria-label="Collections">
      <div className="card-head" style={{ marginBottom: 0 }}>
        <h2 className="card-title">Collections</h2>
        <div className="cluster">
          <button className="btn btn-ghost btn-sm" onClick={onExport} disabled={!collections.length} aria-label="Export collections" title="Export collections and environments"><Icon.arrowDown /></button>
          <label className="btn btn-ghost btn-sm" title="Import an exported file" style={{ cursor: 'pointer' }}>
            Import file
            <input type="file" accept="application/json,.json" hidden onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              try { setError(undefined); await onImportFile(file) } catch (err) { setError(err instanceof Error ? err.message : String(err)) }
            }} />
          </label>
        </div>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      {collections.length === 0 && <p className="muted">Import a link or save a request to start a collection.</p>}
      {collections.map((c) => (
        <div key={c.id} className="stack" style={{ gap: 'var(--space-1)' }}>
          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            <span className="field-label">{c.name} · {c.requests.length}</span>
            <button className="btn btn-ghost btn-sm" aria-label={`Delete collection ${c.name}`} onClick={() => onDeleteCollection(c.id)}><Icon.close /></button>
          </div>
          {c.requests.map((r) => (
            <div key={r.id} className="cluster" style={{ flexWrap: 'nowrap' }}>
              <button
                className={`btn btn-ghost btn-sm ${activeRequestId === r.id ? 'btn-soft' : ''}`}
                style={{ flex: 1, justifyContent: 'flex-start', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}
                onClick={() => onOpen(c, r)}
                title={`${r.method} ${r.url}`}
              >
                <span className="mono" style={{ fontSize: 11, marginRight: 6 }}>{r.method}</span>
                {r.name || r.url}
              </button>
              <button className="btn btn-ghost btn-sm" aria-label={`Delete ${r.name || r.url}`} onClick={() => onDeleteRequest(c.id, r.id)}><Icon.close /></button>
            </div>
          ))}
        </div>
      ))}
    </section>
  )
}

function KeyValueEditor({ rows, keyLabel, valueLabel, onChange }: {
  rows: KeyValue[]; keyLabel: string; valueLabel: string; onChange: (rows: KeyValue[]) => void
}) {
  const update = (i: number, patch: Partial<KeyValue>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <div className="stack" style={{ gap: 'var(--space-2)' }}>
      {rows.map((r, i) => (
        <div key={i} className="cluster" style={{ flexWrap: 'nowrap' }}>
          <input type="checkbox" aria-label={`Enable ${r.key || keyLabel}`} checked={r.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} />
          <input className="input mono" style={{ flex: 1, minWidth: 0 }} aria-label={keyLabel} placeholder={keyLabel} value={r.key} onChange={(e) => update(i, { key: e.target.value })} />
          <input className="input mono" style={{ flex: 2, minWidth: 0 }} aria-label={valueLabel} placeholder={valueLabel} value={r.value} onChange={(e) => update(i, { value: e.target.value })} />
          <button className="btn btn-ghost btn-sm" aria-label={`Remove ${keyLabel.toLowerCase()}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}><Icon.close /></button>
        </div>
      ))}
      <div>
        <button className="btn btn-outline btn-sm" onClick={() => onChange([...rows, { key: '', value: '', enabled: true }])}>Add {keyLabel.toLowerCase()}</button>
      </div>
    </div>
  )
}

function AssertionEditor({ rows, onChange }: { rows: Assertion[]; onChange: (rows: Assertion[]) => void }) {
  const set = (i: number, next: Assertion) => onChange(rows.map((r, j) => (j === i ? next : r)))
  return (
    <div className="stack" style={{ gap: 'var(--space-2)' }}>
      {rows.map((a, i) => (
        <div key={i} className="cluster" style={{ flexWrap: 'nowrap' }}>
          <select className="input" aria-label="Check" value={a.kind} onChange={(e) => {
            const kind = e.target.value as Assertion['kind']
            set(i, kind === 'status' ? { kind, status: 200 } : kind === 'max-time' ? { kind, ms: 1000 } : kind === 'exists' ? { kind, path: '$.' } : { kind, path: '$.', value: '' })
          }}>
            <option value="status">Status is</option>
            <option value="exists">JSON field exists</option>
            <option value="equals">JSON field equals</option>
            <option value="max-time">Time under (ms)</option>
          </select>
          {a.kind === 'status' && <input className="input" type="number" aria-label="Status" value={a.status} onChange={(e) => set(i, { kind: 'status', status: Number(e.target.value) })} />}
          {a.kind === 'max-time' && <input className="input" type="number" aria-label="Milliseconds" value={a.ms} onChange={(e) => set(i, { kind: 'max-time', ms: Number(e.target.value) })} />}
          {(a.kind === 'exists' || a.kind === 'equals') && (
            <input className="input mono" style={{ flex: 1, minWidth: 0 }} aria-label="JSON path" placeholder="$.data.id" value={a.path} onChange={(e) => set(i, { ...a, path: e.target.value })} />
          )}
          {a.kind === 'equals' && (
            <input className="input mono" style={{ flex: 1, minWidth: 0 }} aria-label="Expected value" placeholder="expected" value={a.value} onChange={(e) => set(i, { ...a, value: e.target.value })} />
          )}
          <button className="btn btn-ghost btn-sm" aria-label="Remove check" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Icon.close /></button>
        </div>
      ))}
      <div>
        <button className="btn btn-outline btn-sm" onClick={() => onChange([...rows, { kind: 'status', status: 200 }])}>Add check</button>
      </div>
    </div>
  )
}

function ExtractEditor({ rows, onChange }: { rows: Extraction[]; onChange: (rows: Extraction[]) => void }) {
  const set = (i: number, patch: Partial<Extraction>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  return (
    <div className="stack" style={{ gap: 'var(--space-2)' }}>
      <p className="subtle">Copy a value from the JSON response into the active environment, for the next request to use as {'{{name}}'}.</p>
      {rows.map((r, i) => (
        <div key={i} className="cluster" style={{ flexWrap: 'nowrap' }}>
          <input className="input mono" style={{ flex: 1, minWidth: 0 }} aria-label="Variable name" placeholder="token" value={r.variable} onChange={(e) => set(i, { variable: e.target.value })} />
          <input className="input mono" style={{ flex: 2, minWidth: 0 }} aria-label="JSON path" placeholder="$.token" value={r.path} onChange={(e) => set(i, { path: e.target.value })} />
          <button className="btn btn-ghost btn-sm" aria-label="Remove value" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Icon.close /></button>
        </div>
      ))}
      <div>
        <button className="btn btn-outline btn-sm" onClick={() => onChange([...rows, { variable: '', path: '$.' }])}>Add value</button>
      </div>
    </div>
  )
}

function statusTone(status: number): string {
  if (status >= 200 && status < 300) return 'tag-success'
  if (status >= 400) return 'tag-danger'
  return 'tag-warning'
}

function ResponseCard({ result, sending }: { result?: Result; sending: boolean }) {
  const [view, setView] = useState<'body' | 'headers'>('body')
  const pretty = useMemo(() => {
    if (!result?.response) return ''
    try { return JSON.stringify(JSON.parse(result.response.body), null, 2) } catch { return result.response.body }
  }, [result])

  if (sending) return <section className="card card-raised cluster muted" role="status"><span className="spinner" aria-hidden /> Sending</section>
  if (!result) return null
  if (result.error) {
    return <section className="card card-raised stack" aria-label="Response"><p className="field-error" role="alert">{result.error}</p></section>
  }
  const res = result.response
  if (!res) return null
  const passed = result.checks.filter((c) => c.pass).length
  return (
    <section className="card card-raised stack" aria-label="Response">
      <div className="cluster">
        <span className={`tag ${statusTone(res.status)}`}>{res.status} {res.statusText}</span>
        <span className="subtle num">{Math.round(res.timeMs)} ms · {res.size} bytes</span>
        {result.checks.length > 0 && <span className={`tag ${passed === result.checks.length ? 'tag-success' : 'tag-danger'}`}>{passed}/{result.checks.length} checks passed</span>}
      </div>
      {result.notes.map((n) => <p key={n} className="subtle">{n}</p>)}
      {result.checks.map((c) => (
        <div key={c.label} className="row-kv">
          <span className="cluster" style={{ gap: 6 }}>{c.pass ? <Icon.check /> : <Icon.fail />}{c.label}</span>
          <span className="muted">{c.detail}</span>
        </div>
      ))}
      <div className="segmented segmented-sm" role="group" aria-label="Response view" style={{ alignSelf: 'flex-start' }}>
        <button type="button" aria-pressed={view === 'body'} onClick={() => setView('body')}>Body</button>
        <button type="button" aria-pressed={view === 'headers'} onClick={() => setView('headers')}>Headers</button>
      </div>
      {view === 'body' ? (
        <pre className="input mono" style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 420, overflow: 'auto' }}>{pretty || '(empty body)'}</pre>
      ) : (
        <div className="stack" style={{ gap: 'var(--space-1)' }}>
          {res.headers.map(([k, v]) => <div key={k} className="row-kv"><span className="mono">{k}</span><span className="mono break">{v}</span></div>)}
        </div>
      )}
    </section>
  )
}

function HistoryCard({ history, onOpen }: { history: ApiState['history']; onOpen: (request: ApiRequest) => void }) {
  if (!history.length) return null
  return (
    <section className="card stack" aria-label="History">
      <span className="field-label">History</span>
      {history.slice(0, 10).map((h) => (
        <button key={h.at} className="btn btn-ghost btn-sm" style={{ justifyContent: 'space-between' }} onClick={() => onOpen(h.request)}>
          <span className="mono">{h.request.method} {h.request.url}</span>
          <span className="subtle">{h.error ? 'Failed' : `${h.status ?? ''} · ${Math.round(h.timeMs ?? 0)} ms`}</span>
        </button>
      ))}
    </section>
  )
}

function downloadText(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}
