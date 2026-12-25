import { useId, useMemo, useRef, useState } from 'react'
import {
  DEFAULT_ALLOWED_DELAY_MS, judgeSync, parseChainDocs, readChain,
  type ChainDoc, type ChainReading, type PastedChain, type SyncStatus, type Verdict,
} from '../lib/chain-sync'
import { plural, t, useT } from '../lib/i18n'
import { MongoSyntaxError } from '../lib/mongo-shell'
import { maskRpcUrl } from '../lib/rpc-config'
import { RpcStatusTag } from './rpc-page'
import { ToolIntro } from './tool-kit'

const PLACEHOLDER = `{
    "chainId" : "8453",
    "name" : "Base",
    "rpcs" : [ "https://rpc.example.com" ],
    "currentBlock" : NumberInt(74944562),
    "lastUpdateBlockAt" : ISODate("2026-12-25T06:14:48.728+0000")
}`

const DEFAULT_SECONDS = String(DEFAULT_ALLOWED_DELAY_MS / 1000)

const STATUS: Record<SyncStatus, { label: string; tag: string }> = {
  synced: { label: 'Synced', tag: 'tag-success' },
  outdated: { label: 'Old document, synced when saved', tag: 'tag-warning' },
  stopped: { label: 'Not synced', tag: 'tag-danger' },
  behind: { label: 'Not synced', tag: 'tag-danger' },
  ahead: { label: 'Ahead of the RPC', tag: 'tag-warning' },
  stuck: { label: 'RPC may be stuck', tag: 'tag-warning' },
  unknown: { label: 'Could not check', tag: 'tag-warning' },
}

/** "3 min 24 s": a length of time in its two largest units. */
function durationText(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return t('{s} s', { s })
  if (s < 3600) return t('{m} min {s} s', { m: Math.floor(s / 60), s: s % 60 })
  if (s < 86400) return t('{h} h {m} min', { h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60) })
  return t('{d} d {h} h', { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600) })
}

const blockText = (block: bigint) => block.toLocaleString('en-US')

/** One sentence on why the chain got its verdict, and what to do about it. */
function reasonOf(doc: ChainDoc, reading: ChainReading, verdict: Verdict, newestSave?: number): string {
  const saved = verdict.delayWhenSaved === undefined ? '' : durationText(verdict.delayWhenSaved)
  const age = doc.savedAt === undefined ? '' : durationText(reading.checkedAt - doc.savedAt)
  switch (verdict.status) {
    case 'synced': return t('currentBlock is within the allowed delay of the newest block.')
    case 'outdated': return t('currentBlock was {saved} behind when this document was saved, {age} ago, and the chain has moved on since. Copy the document again to check it as it is now.', { saved, age })
    case 'stopped': return t('currentBlock was {saved} behind when this document was saved, but another document here was saved {gap} later: this chain seems to have stopped updating.', { saved, gap: durationText((newestSave ?? 0) - (doc.savedAt ?? 0)) })
    case 'behind': return doc.savedAt === undefined
      ? t('currentBlock is too far behind. The document has no lastUpdateBlockAt, so it may also just be old.')
      : t('currentBlock was already {saved} behind when this document was saved, {age} ago.', { saved, age })
    case 'ahead': return t('currentBlock is past the newest block the RPCs know. The RPCs are behind, or currentBlock is wrong.')
    case 'stuck': return t('currentBlock is level with the RPCs, but their newest block was made {age} ago. The RPCs are stuck, or the chain makes no blocks.', { age: durationText(reading.checkedAt - (reading.headTime ?? reading.checkedAt)) })
    case 'unknown': return verdict.blocks === undefined
      ? t('None of the RPCs in this document gave the newest block of chain {id}.', { id: doc.chainId })
      : t('No RPC in this document gave the time of these blocks, so how far behind it is in time is not known.')
  }
}

function Figure({ label, value }: { label: string; value?: string }) {
  return <div className="sync-figure"><span className="subtle">{label}</span><span className="num">{value ?? '—'}</span></div>
}

function ChainRow({ chain, index, reading, verdict, newestSave }: { chain: PastedChain; index: number; reading?: ChainReading | 'reading'; verdict?: Verdict; newestSave?: number }) {
  const tr = useT()
  const { doc } = chain
  const done = reading !== 'reading' ? reading : undefined
  const failed = done?.rpcs.filter((r) => !r.test.ok).length ?? 0
  return (
    <li className="tx-item">
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <span className="cluster">
          <strong>{chain.name ?? (doc ? tr('Chain {id}', { id: doc.chainId }) : tr('Document {n}', { n: index + 1 }))}</strong>
          {doc && chain.name && <span className="subtle num">{tr('Chain {id}', { id: doc.chainId })}</span>}
          {doc?.flags.map((flag) => <span key={flag} className="tag mono">{flag}</span>)}
        </span>
        {reading === 'reading' && <span className="subtle cluster" role="status"><span className="spinner" aria-hidden /> {tr('Checking…')}</span>}
        {verdict && <span className={`tag ${STATUS[verdict.status].tag}`}>{tr(STATUS[verdict.status].label)}</span>}
        {chain.problem && <span className="tag tag-danger">{tr('Cannot be checked')}</span>}
      </div>
      {chain.problem && <span className="field-error">{tr(chain.problem)}</span>}
      {doc && (
        <div className="sync-figures">
          <Figure label="currentBlock" value={blockText(doc.currentBlock)} />
          <Figure label={tr('Latest block')} value={done?.head !== undefined ? blockText(done.head) : undefined} />
          <Figure label={tr('Blocks behind')} value={verdict?.blocks !== undefined ? blockText(verdict.blocks) : undefined} />
          <Figure label={tr('Time behind')} value={verdict?.delay !== undefined ? durationText(verdict.delay) : undefined} />
          <Figure label={tr('Behind when saved')} value={verdict?.delayWhenSaved !== undefined ? durationText(verdict.delayWhenSaved) : undefined} />
        </div>
      )}
      {doc && done && verdict && <p className="muted sync-reason">{reasonOf(doc, done, verdict, newestSave)}</p>}
      {done && (
        <details open={failed > 0}>
          <summary className="subtle">{tr('{ok} of {total} RPCs answered for this chain', { ok: done.rpcs.length - failed, total: done.rpcs.length })}</summary>
          <ul className="sync-rpcs">
            {done.rpcs.map(({ url, test }) => (
              <li key={url} className="cluster" style={{ justifyContent: 'space-between' }}>
                <span className="mono break" title={tr('The path and query of the URL are hidden because they often hold an API key')}>{maskRpcUrl(url)}</span>
                <RpcStatusTag status={test} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  )
}

/**
 * Checks whether `currentBlock` in pasted MongoDB chain documents has caught up with each chain. The documents hold
 * RPC URLs with API keys, so the text stays in this component: it is not put in the URL, saved, or cached.
 */
export function ChainSyncPage() {
  const tr = useT()
  const uid = useId()
  const [text, setText] = useState('')
  const [seconds, setSeconds] = useState(DEFAULT_SECONDS)
  const [readings, setReadings] = useState<Record<number, ChainReading | 'reading'>>({})
  // Answers to a check that a newer one, or a change of the text, has replaced are dropped.
  const run = useRef(0)

  const parsed = useMemo((): { chains: PastedChain[]; error?: MongoSyntaxError } => {
    try {
      return { chains: parseChainDocs(text) }
    } catch (e) {
      if (e instanceof MongoSyntaxError) return { chains: [], error: e }
      throw e
    }
  }, [text])
  const { chains, error } = parsed

  const validSeconds = /^\d+$/.test(seconds.trim())
  const allowedDelay = validSeconds ? Number(seconds.trim()) * 1000 : DEFAULT_ALLOWED_DELAY_MS
  const saves = chains.flatMap(({ doc }) => (doc?.savedAt !== undefined ? [doc.savedAt] : []))
  const newestSave = saves.length ? Math.max(...saves) : undefined
  const verdicts = chains.map(({ doc }, i) => {
    const reading = readings[i]
    return doc && reading && reading !== 'reading' ? judgeSync(doc, reading, { allowedDelay, newestSave }) : undefined
  })
  const checkable = chains.filter((c) => c.doc).length
  const checking = Object.values(readings).includes('reading')
  const judged = verdicts.filter((v) => v !== undefined)
  const count = (...statuses: SyncStatus[]) => judged.filter((v) => statuses.includes(v.status)).length
  const synced = count('synced')
  const notSynced = count('behind', 'stopped')
  // A document that cannot be checked has no verdict, but it is not synced for certain either.
  const unsure = judged.length - synced - notSynced + (chains.length - checkable)

  const change = (next: string) => {
    run.current++
    setText(next)
    setReadings({})
  }
  const check = (ev: React.FormEvent) => {
    ev.preventDefault()
    const id = ++run.current
    const jobs = chains.flatMap(({ doc }, i) => (doc ? [{ doc, i }] : []))
    setReadings(Object.fromEntries(jobs.map(({ i }) => [i, 'reading' as const])))
    for (const { doc, i } of jobs) {
      void readChain(doc).then((reading) => {
        if (run.current === id) setReadings((prev) => ({ ...prev, [i]: reading }))
      })
    }
  }

  return (
    <>
      <ToolIntro title="Chain sync">{tr('Paste chain documents copied from MongoDB to see whether currentBlock has caught up with the newest block of each chain.')}</ToolIntro>

      <form className="card card-raised stack" onSubmit={check} aria-label={tr('Documents')}>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-docs`}>{tr('Chain documents, one after another')}</label>
          <textarea
            id={`${uid}-docs`} className="input mono" rows={12} spellCheck={false} autoComplete="off" value={text} placeholder={PLACEHOLDER}
            onChange={(e) => change(e.target.value)} aria-invalid={Boolean(error)} aria-describedby={`${uid}-note`}
          />
          {error && <span className="field-error" role="alert">{tr('Line {line}, column {column}', { line: error.line, column: error.column })}: {tr(error.problem, { found: error.found })}.</span>}
          <span className="subtle" id={`${uid}-note`}>{tr('Every URL in rpcs and additionalRpcs is asked straight from this browser. The text is not saved and not put in the link, since those URLs often hold an API key.')}</span>
        </div>
        <div className="field">
          <label className="field-label" htmlFor={`${uid}-delay`}>{tr('Allowed delay, in seconds')}</label>
          <input id={`${uid}-delay`} className="input mono" inputMode="numeric" autoComplete="off" value={seconds} onChange={(e) => setSeconds(e.target.value)} aria-invalid={!validSeconds} />
          {validSeconds
            ? <span className="subtle">{tr('A chain is synced when currentBlock was made at most this long before the newest block. Time is compared, not blocks, because chains make blocks at different speeds.')}</span>
            : <span className="field-error" role="alert">{tr('Enter a whole number of seconds. {default} is used until then.', { default: DEFAULT_SECONDS })}</span>}
        </div>
        <div className="cluster">
          <button className="btn btn-accent" type="submit" disabled={checkable === 0 || checking}>{checking ? tr('Checking…') : judged.length ? tr('Check again') : tr('Check sync')}</button>
          {text && <button className="btn btn-ghost" type="button" onClick={() => change('')}>{tr('Clear')}</button>}
        </div>
      </form>

      {chains.length > 0 && (
        <section className="card card-raised" aria-label={tr('Chains')}>
          <div className="card-head">
            <h2 className="card-title">{plural(chains.length, '{count} chain', '{count} chains')}</h2>
            {judged.length > 0 && (
              <span className="cluster" role="status">
                {synced > 0 && <span className="tag tag-success">{tr('{count} synced', { count: synced })}</span>}
                {notSynced > 0 && <span className="tag tag-danger">{tr('{count} not synced', { count: notSynced })}</span>}
                {unsure > 0 && <span className="tag tag-warning">{tr('{count} not certain', { count: unsure })}</span>}
              </span>
            )}
          </div>
          <ul className="tx-list">
            {chains.map((chain, i) => <ChainRow key={i} chain={chain} index={i} reading={readings[i]} verdict={verdicts[i]} newestSave={newestSave} />)}
          </ul>
        </section>
      )}
    </>
  )
}
