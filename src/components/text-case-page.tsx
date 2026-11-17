import { useId, useMemo, useState } from 'react'
import { TEXT_CASES, textCases, wordsOf } from '../lib/text-case'
import { CopyButton, Icon, ValueRow } from './ui'

type Mode = 'editor' | 'list'

/** Converts a text to each common case: in an editor that rewrites the text, or as a list of every case. */
export function TextCasePage() {
  const uid = useId()
  const [mode, setMode] = useState<Mode>('editor')
  const [text, setText] = useState('')

  return (
    <>
      <div className="intro">
        <h1>Text case</h1>
        <p className="muted">Convert a text to another case. An EVM address also shows its EIP-55 checksum.</p>
      </div>

      <div className="segmented segmented-sm" role="group" aria-label="View" style={{ alignSelf: 'flex-start' }}>
        <button type="button" aria-pressed={mode === 'editor'} onClick={() => setMode('editor')}>Editor</button>
        <button type="button" aria-pressed={mode === 'list'} onClick={() => setMode('list')}>All cases</button>
      </div>

      {mode === 'editor' ? (
        <Editor text={text} onChange={setText} id={`${uid}-editor`} />
      ) : (
        <CaseList text={text} onChange={setText} id={`${uid}-list`} />
      )}
    </>
  )
}

function Editor({ text, onChange, id }: { text: string; onChange: (text: string) => void; id: string }) {
  const stats = useMemo(() => ({
    characters: text.length,
    words: wordsOf(text).length,
    lines: text ? text.split('\n').length : 0,
  }), [text])
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'text.txt'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="card card-raised stack" aria-label="Text editor">
      <label className="sr-only" htmlFor={id}>Text</label>
      <textarea id={id} className="input" rows={10} spellCheck={false} value={text} placeholder="Type or paste your content here" onChange={(e) => onChange(e.target.value)} />
      <div className="cluster" style={{ justifyContent: 'space-between' }}>
        <div className="cluster">
          <CopyButton value={text} label="Copy text" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={download} disabled={!text} aria-label="Download as text file" title="Download as text file"><Icon.arrowDown /></button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onChange('')} disabled={!text} aria-label="Clear text" title="Clear text"><Icon.close /></button>
        </div>
        <span className="subtle num">Characters: {stats.characters} · Words: {stats.words} · Lines: {stats.lines}</span>
      </div>
      <div className="cluster">
        {TEXT_CASES.filter((c) => c.prose).map((c) => (
          <button
            key={c.label} type="button" className="btn btn-outline btn-sm" disabled={!text}
            onClick={() => {
              const converted = c.apply(text)
              onChange(converted)
              navigator.clipboard?.writeText(converted).catch(() => undefined)
            }}
          >{c.label}</button>
        ))}
      </div>
    </section>
  )
}

function CaseList({ text, onChange, id }: { text: string; onChange: (text: string) => void; id: string }) {
  const cases = useMemo(() => (text ? textCases(text) : []), [text])

  return (
    <>
      <section className="card card-raised stack" aria-label="Text to convert">
        <div className="field">
          <label className="field-label" htmlFor={id}>Text</label>
          <textarea id={id} className="input" rows={4} spellCheck={false} value={text} placeholder="hello world, or someVariableName" onChange={(e) => onChange(e.target.value)} />
        </div>
      </section>

      {cases.length > 0 && (
        <section className="card stack" aria-label="Converted text">
          {cases.map((c) => <ValueRow key={c.label} label={c.label} value={c.value} />)}
        </section>
      )}
    </>
  )
}
