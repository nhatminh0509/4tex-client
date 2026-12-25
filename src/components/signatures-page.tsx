import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { getAddress, hashMessage, isAddress, isHex, type Address, type Hex, type SignableMessage } from 'viem'
import { useAccount, usePublicClient, useSwitchChain } from 'wagmi'
import { signMessage, signTypedData } from 'wagmi/actions'
import { config } from '../wagmi'
import { navigate, routeHref, SIGN_TABS, type SignQuery, type SignTab } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { V4_BY_ID } from '../v4/chains'
import { emptyMessage, encodeType, structParams, type TypedTypes } from '../explorer/eip712-types'
import { readDomain, type DomainRead } from '../explorer/eip712-domain'
import { signatureParts } from '../explorer/signature-parts'
import { parseTypedData, toTypedData, typedDataHashes, typedDataJson, viemTypedData, type Eip712Domain, type TypedData, type TypedDataHashes } from '../explorer/typed-data'
import { messageFromValues, parseTypesInput, rootTypes, valuesFromMessage, type FieldValues, type TypesFormat, type TypesInput } from '../explorer/types-input'
import { recoverSigner, verifySignature, type SignedPayload, type Verification } from '../explorer/verify-signature'
import { ArgumentCalls, EditsForm, editsAreValid } from './argument-calls'
import { NestedDecodeProvider } from './tx-view/nested-context'
import { CopyButton, ValueRow } from './ui'

// Signs messages and EIP-712 typed data with the connected wallet, checks signatures, and splits them into r, s and v.
// Typed data is built from struct types typed in any common form, a domain (typed or read from the contract) and a
// message typed field by field.
// Nothing here holds a key: every signature is asked of the wallet.


const TAB_LABELS: Record<SignTab, string> = { message: 'Message', typed: 'Typed data', verify: 'Verify', recover: 'Recover', split: 'Split signature' }

/** What the Verify and Recover tabs are filled with: what was signed, the signature and (for Verify) the signer. */
type VerifyInput = { kind: 'message' | 'typed'; text: string; hex: boolean; signature: string; address: string }

/** Writes a tab's input to the URL. */
type QueryWriter = (query: SignQuery) => void

const flag = (on: boolean) => (on ? '1' : '')

/** JSON from a query parameter, or the fallback when it is missing or not an object. */
function readJson<T extends object>(text: string | undefined, fallback: T): T {
  try {
    const value: unknown = text ? JSON.parse(text) : undefined
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as T) : fallback
  } catch {
    return fallback
  }
}

const verifyInputFrom = (query: SignQuery = {}): VerifyInput => ({
  kind: query.kind === 'typed' ? 'typed' : 'message',
  text: query.text ?? '',
  hex: query.hex === '1',
  signature: query.sig ?? '',
  address: query.addr ?? '',
})

const verifyQueryOf = (input: VerifyInput, withAddress: boolean): SignQuery => ({
  kind: input.kind === 'typed' ? 'typed' : '',
  text: input.text,
  hex: input.kind === 'message' ? flag(input.hex) : '',
  sig: input.signature,
  addr: withAddress ? input.address : '',
})

/** Keeps the URL in step with a tab's input, so the page can be reloaded or shared as it is. */
function useQuerySync(query: SignQuery, write: QueryWriter) {
  const key = JSON.stringify(query)
  useEffect(() => {
    write(query)
    // The key stands for the query's content; a new object with the same content need not be written again.
  }, [key, write])
}

const messageOf = (e: unknown) => {
  const err = e as { shortMessage?: unknown; message?: unknown }
  const text = typeof err?.shortMessage === 'string' ? err.shortMessage : typeof err?.message === 'string' ? err.message : String(e)
  return text.split('\n')[0]
}

/** A message as typed: text, or raw bytes as 0x hex. Undefined when hex was asked for and the text is not hex. */
const signable = (text: string, hex: boolean): SignableMessage | undefined => {
  if (!hex) return text
  const value = text.trim()
  return isHex(value) && value.length % 2 === 0 ? { raw: value } : undefined
}

export function SignaturesPage({ chainId, tab, query, onTabChange, onConnect }: {
  chainId: number
  tab: SignTab
  query?: SignQuery
  onTabChange: (tab: SignTab) => void
  onConnect: () => void
}) {
  const tr = useT()
  // Each tab keeps its input in the URL. Typing writes the URL; a URL the page did not write (a link opened here, back
  // or forward, another tab) mounts the tab afresh with the input it holds. The last href written stops the loop.
  const href = routeHref({ view: 'sign', tab, query })
  const written = useRef(href)
  const [mount, setMount] = useState(0)
  useEffect(() => {
    if (href === written.current) return
    written.current = href
    setMount((m) => m + 1)
  }, [href])
  const writeQuery = useCallback<QueryWriter>((next) => {
    const route = { view: 'sign', tab, query: next } as const
    written.current = routeHref(route)
    navigate(route, { replace: true })
  }, [tab])
  const toVerify = (next: SignQuery) => navigate({ view: 'sign', tab: 'verify', query: next })
  const key = `${tab}-${mount}`
  return (
    <>
      <div className="intro">
        <h1>{tr('Signatures')}</h1>
        <p className="muted">{tr('Sign a message or EIP-712 typed data with your wallet, build typed data from its struct types, verify a signature (plain keys and smart accounts), recover its signer and split it into r, s and v.')}</p>
      </div>
      <nav className="tx-tabs" role="tablist" aria-label={tr('Signature tools')}>
        {SIGN_TABS.map((id) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => onTabChange(id)}>{tr(TAB_LABELS[id])}</button>
        ))}
      </nav>
      {tab === 'message' && <MessageTab key={key} query={query} onQuery={writeQuery} onConnect={onConnect} onVerify={toVerify} />}
      {tab === 'typed' && <TypedDataTab key={key} chainId={chainId} query={query} onQuery={writeQuery} onConnect={onConnect} onVerify={toVerify} />}
      {tab === 'verify' && <VerifyTab key={key} chainId={chainId} query={query} onQuery={writeQuery} />}
      {tab === 'recover' && <RecoverTab key={key} query={query} onQuery={writeQuery} />}
      {tab === 'split' && <SplitTab key={key} query={query} onQuery={writeQuery} />}
    </>
  )
}

/** A notice for when no wallet is connected, with the button that connects one. */
function ConnectHint({ onConnect }: { onConnect: () => void }) {
  const tr = useT()
  return (
    <div className="notice notice-info cluster" style={{ justifyContent: 'space-between' }}>
      <span>{tr('Connect a wallet to sign. Verifying and splitting work without one.')}</span>
      <button className="btn btn-sm" onClick={onConnect}>{tr('Connect a wallet')}</button>
    </div>
  )
}

/** A signature just made: the value, its parts, and a button that checks it on the Verify tab. */
function SignatureResult({ signature, onVerify }: { signature: Hex; onVerify: () => void }) {
  const tr = useT()
  return (
    <div className="card stack" aria-live="polite">
      <h2>{tr('Signature')}</h2>
      <ValueRow label={tr('Signature')} value={signature} />
      <SignatureParts signature={signature} />
      <button className="btn btn-outline" style={{ alignSelf: 'flex-start' }} onClick={onVerify}>{tr('Verify this signature')}</button>
    </div>
  )
}

function SignatureParts({ signature }: { signature: string }) {
  const tr = useT()
  const parts = useMemo((): { ok: ReturnType<typeof signatureParts> } | { error: string } => {
    try {
      return { ok: signatureParts(signature) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [signature])
  if ('error' in parts) return <p className="muted" role="alert">{tr(parts.error)}</p>
  const p = parts.ok
  return (
    <div className="stack">
      <ValueRow label="r" value={p.r} />
      <ValueRow label="s" value={p.s} />
      <ValueRow label="v" value={String(p.v)} />
      <ValueRow label="yParity" value={String(p.yParity)} />
      <ValueRow label={tr('65 bytes (r, s, v)')} value={p.signature} />
      <ValueRow label={tr('Compact (EIP-2098)')} value={p.compact} />
    </div>
  )
}

function MessageTab({ query = {}, onQuery, onConnect, onVerify }: {
  query?: SignQuery
  onQuery: QueryWriter
  onConnect: () => void
  onVerify: (query: SignQuery) => void
}) {
  const tr = useT()
  const uid = useId()
  const { address, isConnected } = useAccount()
  const [text, setText] = useState(query.msg ?? '')
  const [hex, setHex] = useState(query.hex === '1')
  useQuerySync({ msg: text, hex: flag(hex) }, onQuery)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ signature: Hex; address: Address } | { error: string }>()
  const message = signable(text, hex)
  const hash = message !== undefined && text ? hashMessage(message) : undefined
  const edit = (next: string, nextHex = hex) => {
    setText(next)
    setHex(nextHex)
    setResult(undefined)
  }
  const sign = async () => {
    if (message === undefined || !address) return
    setBusy(true)
    try {
      setResult({ signature: await signMessage(config, { message }), address })
    } catch (e) {
      setResult({ error: messageOf(e) })
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <section className="card card-raised stack" aria-label={tr('Message to sign')}>
        <div className="segmented segmented-sm" role="group" aria-label={tr('Message format')} style={{ alignSelf: 'flex-start' }}>
          <button type="button" aria-pressed={!hex} onClick={() => edit(text, false)}>{tr('Text')}</button>
          <button type="button" aria-pressed={hex} onClick={() => edit(text, true)}>{tr('Hex bytes')}</button>
        </div>
        <div className="field">
          <label htmlFor={`${uid}-message`} className="field-label">{tr('Message')}</label>
          <textarea id={`${uid}-message`} className="input mono" rows={4} spellCheck={false} value={text}
            placeholder={hex ? '0x…' : tr('Hello')} onChange={(e) => edit(e.target.value)} />
        </div>
        {hex && text.trim() && message === undefined && <p className="muted" role="alert">{tr('Expected 0x hex with an even number of digits.')}</p>}
        {hash && <ValueRow label={tr('Hash (EIP-191)')} value={hash} />}
        {!isConnected && <ConnectHint onConnect={onConnect} />}
        <button className="btn btn-accent" style={{ alignSelf: 'flex-start' }} disabled={!isConnected || !text || message === undefined || busy} onClick={sign}>
          {busy ? tr('Waiting for the wallet…') : tr('Sign with wallet')}
        </button>
        {result && 'error' in result && <div className="notice notice-danger" role="alert">{result.error}</div>}
      </section>
      {result && 'signature' in result && (
        <SignatureResult signature={result.signature} onVerify={() => onVerify(verifyQueryOf({ kind: 'message', text, hex, signature: result.signature, address: result.address }, true))} />
      )}
    </>
  )
}

/** The chain id a domain names, as a number. */
const domainChainId = (domain: Eip712Domain): number | undefined =>
  domain.chainId === undefined ? undefined : Number(domain.chainId)

const DOMAIN_KEYS = ['name', 'version', 'chainId', 'verifyingContract', 'salt'] as const
type DomainKey = (typeof DOMAIN_KEYS)[number]
type DomainValues = Record<DomainKey, string>
const DOMAIN_PLACEHOLDERS: DomainValues = { name: 'MyProtocol', version: '1', chainId: '1', verifyingContract: '0x…', salt: '0x… (32 bytes)' }
const FORMAT_LABELS: Record<TypesFormat, string> = {
  solidity: 'Solidity structs', encodeType: 'an encodeType string', json: 'types (JSON or a JavaScript object)', typedData: 'typed data (JSON or a JavaScript object)',
}

const ARRAY_SUFFIX = /(\[\d*\])+$/

/** A hint of how to type a field. */
const fieldPlaceholder = (types: TypedTypes, type: string): string => {
  if (ARRAY_SUFFIX.test(type)) {
    const base = type.replace(ARRAY_SUFFIX, '')
    return types[base] ? `[${JSON.stringify(emptyMessage(types, base))}]` : '["…", "…"]'
  }
  if (type === 'address') return '0x…'
  if (type === 'bool') return 'true or false'
  if (type === 'bytes' || type.startsWith('bytes')) return '0x…'
  return type
}

/**
 * The form of a struct: one input per field, nested structs as indented groups, arrays as one JSON input. Calldata in
 * a field (the `data` of a Safe transaction) is decoded below the struct's fields, with editable values.
 */
function StructFields({ types, typeName, path, values, onChange, idPrefix, formId }: {
  types: TypedTypes
  typeName: string
  path: string
  values: FieldValues
  onChange: (key: string, value: string) => void
  idPrefix: string
  formId: string
}) {
  const params = useMemo(() => structParams(types, typeName), [types, typeName])
  const keys = params.map((p) => (path ? `${path}.${p.name}` : p.name ?? ''))
  const texts = keys.map((key) => values[key] ?? '')
  return (
    <>
      {(types[typeName] ?? []).map((f) => {
        const key = path ? `${path}.${f.name}` : f.name
        const label = <>{f.name} <span className="subtle mono">{f.type}</span></>
        if (!ARRAY_SUFFIX.test(f.type) && types[f.type]) {
          return (
            <div key={key} className="stack" style={{ borderLeft: '2px solid var(--border)', paddingLeft: 'var(--space-3)' }}>
              <span className="field-label">{label}</span>
              <StructFields types={types} typeName={f.type} path={key} values={values} onChange={onChange} idPrefix={idPrefix} formId={formId} />
            </div>
          )
        }
        return (
          <div key={key} className="field">
            <label htmlFor={`${idPrefix}-${key}`} className="field-label">{label}</label>
            <input id={`${idPrefix}-${key}`} className="input mono" spellCheck={false} value={values[key] ?? ''}
              placeholder={fieldPlaceholder(types, f.type)} onChange={(e) => onChange(key, e.target.value)} />
          </div>
        )
      })}
      <ArgumentCalls inputs={params} texts={texts} formId={formId} onChange={(next) => {
        // An edit changes the one field that carries the edited call.
        const i = next.findIndex((text, j) => text !== texts[j])
        if (i >= 0) onChange(keys[i], next[i])
      }} />
    </>
  )
}

/** The domain's fields as typed in its form; an empty field is left out of the domain. */
const domainFromValues = (values: DomainValues) =>
  Object.fromEntries(DOMAIN_KEYS.filter((k) => values[k].trim()).map((k) => [k, values[k].trim()]))

const valuesFromDomain = (domain: Record<string, unknown>): DomainValues =>
  Object.fromEntries(DOMAIN_KEYS.map((k) => [k, domain[k] === undefined ? '' : String(domain[k])])) as DomainValues

/**
 * Typed data in steps: the struct types (typed in any form), the primary type, the domain
 * (typed, or read from the verifying contract), and the message, typed field by field. Then it is signed.
 */
function TypedDataTab({ chainId, query = {}, onQuery, onConnect, onVerify }: {
  chainId: number
  query?: SignQuery
  onQuery: QueryWriter
  onConnect: () => void
  onVerify: (query: SignQuery) => void
}) {
  const tr = useT()
  const uid = useId()
  const { address, isConnected, chainId: walletChainId } = useAccount()
  const { switchChainAsync } = useSwitchChain()
  const [typesText, setTypesText] = useState(query.types ?? '')
  const [primary, setPrimary] = useState(query.primary ?? '')
  const [domainValues, setDomainValues] = useState<DomainValues>(() =>
    query.domain ? valuesFromDomain(readJson<Record<string, unknown>>(query.domain, {})) : { ...valuesFromDomain({}), chainId: String(chainId) })
  const [values, setValues] = useState<FieldValues>(() => readJson<FieldValues>(query.values, {}))
  // Nothing is written until types are typed, so opening the tab leaves the URL clean.
  const filledValues = Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim()))
  const domainFilled = domainFromValues(domainValues)
  useQuerySync(typesText.trim() ? {
    types: typesText,
    primary,
    domain: Object.keys(domainFilled).length ? JSON.stringify(domainFilled) : '',
    values: Object.keys(filledValues).length ? JSON.stringify(filledValues) : '',
  } : {}, onQuery)
  const [domainRead, setDomainRead] = useState<DomainRead | 'reading'>()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ signature: Hex; address: Address; text: string } | { error: string }>()

  const parsedTypes = useMemo((): TypesInput | { error: string } | undefined => {
    if (!typesText.trim()) return undefined
    try {
      return parseTypesInput(typesText)
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [typesText])

  const types = parsedTypes && 'types' in parsedTypes ? parsedTypes.types : undefined
  const typeNames = useMemo(() => {
    if (!types) return []
    const roots = rootTypes(types)
    return [...roots, ...Object.keys(types).filter((n) => !roots.includes(n))]
  }, [types])
  const primaryType = types?.[primary] ? primary : typeNames[0]

  // Pasting whole typed data fills the primary type, the domain and the message too.
  const onTypesText = (next: string) => {
    setTypesText(next)
    setResult(undefined)
    try {
      const input = parseTypesInput(next)
      if (input.format !== 'typedData') return
      const main = input.primaryType ?? rootTypes(input.types)[0]
      setPrimary(main)
      if (input.domain) setDomainValues(valuesFromDomain(input.domain))
      if (input.message) setValues(valuesFromMessage(input.types, main, input.message))
    } catch {
      // Shown under the input.
    }
  }

  const built = useMemo((): { data: TypedData; hashes: TypedDataHashes } | { error: string } | undefined => {
    if (!types || !primaryType) return undefined
    try {
      const data = toTypedData({ domain: domainFromValues(domainValues), types, primaryType, message: messageFromValues(types, primaryType, values) })
      return { data, hashes: typedDataHashes(data) }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [types, primaryType, domainValues, values])
  const data = built && 'data' in built ? built.data : undefined

  const contract = domainValues.verifyingContract.trim()
  const readChain = Number(domainValues.chainId) || chainId
  const client = usePublicClient({ chainId: V4_BY_ID.has(readChain) ? readChain : chainId })
  const readFromContract = async () => {
    if (!client || !isAddress(contract, { strict: false })) return
    setDomainRead('reading')
    const read = await readDomain(client, getAddress(contract), readChain)
    setDomainRead(read)
    if ('domain' in read) setDomainValues(valuesFromDomain(read.domain))
  }

  const targetChain = data ? domainChainId(data.domain) : undefined
  const wrongChain = isConnected && targetChain !== undefined && walletChainId !== targetChain
  const sign = async () => {
    if (!data || !address || !editsAreValid(`${uid}-edits`)) return
    setBusy(true)
    try {
      // Wallets refuse typed data whose domain names another chain than the one they are on.
      if (wrongChain && targetChain !== undefined) await switchChainAsync({ chainId: targetChain })
      setResult({ signature: await signTypedData(config, viemTypedData(data) as never), address, text: typedDataJson(data) })
    } catch (e) {
      setResult({ error: messageOf(e) })
    } finally {
      setBusy(false)
    }
  }
  const editDomain = (key: DomainKey, value: string) => {
    setDomainValues({ ...domainValues, [key]: value })
    setResult(undefined)
  }
  const editField = (key: string, value: string) => {
    setValues({ ...values, [key]: value })
    setResult(undefined)
  }

  return (
    <>
      <section className="card card-raised stack" aria-label={tr('Struct types')}>
        <h2>{tr('1. Types')}</h2>
            <div className="field">
              <label htmlFor={`${uid}-types`} className="field-label">{tr('Solidity structs, an encodeType string, or types / typed data as JSON or a JavaScript object')}</label>
              <textarea id={`${uid}-types`} className="input mono" rows={6} spellCheck={false} value={typesText} onChange={(e) => onTypesText(e.target.value)}
                placeholder={'struct Order { address maker; uint256 amount; Fee fee; }\nstruct Fee { uint16 bps; address to; }\n\nOrder(address maker,uint256 amount,Fee fee)Fee(uint16 bps,address to)'} />
            </div>
            {parsedTypes && 'error' in parsedTypes && <p className="muted" role="alert">{tr(parsedTypes.error)}</p>}
            {parsedTypes && 'format' in parsedTypes && <p className="subtle">{tr('Read as {format}.', { format: tr(FORMAT_LABELS[parsedTypes.format]) })}</p>}
            {typeNames.length > 0 && (
              <div className="field">
                <label htmlFor={`${uid}-primary`} className="field-label">{tr('Primary type (the struct that is signed)')}</label>
                <select id={`${uid}-primary`} className="input" value={primaryType} onChange={(e) => { setPrimary(e.target.value); setResult(undefined) }}>
                  {typeNames.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            )}
        {types && primaryType && <ValueRow label="encodeType" value={encodeType(types, primaryType)} />}
      </section>

      <section className="card stack" aria-label={tr('Domain')}>
        <h2>{tr('2. Domain')}</h2>
        <div className="grid-2">
          {DOMAIN_KEYS.map((k) => (
            <div className="field" key={k}>
              <label htmlFor={`${uid}-d-${k}`} className="field-label">{k}</label>
              <input id={`${uid}-d-${k}`} className="input mono" spellCheck={false} value={domainValues[k]} placeholder={DOMAIN_PLACEHOLDERS[k]}
                onChange={(e) => editDomain(k, e.target.value)} />
            </div>
          ))}
        </div>
        <div className="cluster">
          <button className="btn btn-soft btn-sm" disabled={!isAddress(contract, { strict: false }) || domainRead === 'reading'} onClick={readFromContract}>
            {domainRead === 'reading' ? tr('Reading the domain…') : tr('Read from verifyingContract')}
          </button>
          <span className="subtle">{tr('An empty field is left out of the domain.')}</span>
        </div>
        {domainRead && domainRead !== 'reading' && (
          'error' in domainRead
            ? <div className="notice notice-warning">{tr('Could not read the domain: {error}', { error: domainRead.error })}</div>
            : <p className="muted">{domainRead.source === 'eip5267' ? tr('Domain read with eip712Domain() (EIP-5267).') : tr('The contract has no eip712Domain(); the domain uses its name() and version() where it has them. Check it against the contract.')}</p>
        )}
      </section>

      {types && primaryType && (
        <section className="card stack" aria-label={tr('Message')}>
          <h2>{tr('3. Message')} <span className="subtle mono">{primaryType}</span></h2>
          <EditsForm id={`${uid}-edits`} />
          <NestedDecodeProvider chainId={V4_BY_ID.has(readChain) ? readChain : chainId}>
            <StructFields types={types} typeName={primaryType} path="" values={values} onChange={editField} idPrefix={`${uid}-m`} formId={`${uid}-edits`} />
          </NestedDecodeProvider>
        </section>
      )}

      {built && (
        <section className="card card-raised stack" aria-label={tr('Sign')}>
          <h2>{tr('4. Sign')}</h2>
          {'error' in built ? <p className="muted" role="alert">{tr('Not ready to sign: {error}', { error: built.error })}</p> : (
            <>
              {built.hashes.typeHash && <ValueRow label={tr('Type hash')} value={built.hashes.typeHash} />}
              <ValueRow label={tr('Domain separator')} value={built.hashes.domainSeparator} />
              {built.hashes.structHash && <ValueRow label={tr('Struct hash')} value={built.hashes.structHash} />}
              <ValueRow label={tr('Digest (signed)')} value={built.hashes.digest} />
              <details>
                <summary>{tr('Typed data JSON')}</summary>
                <div className="cluster" style={{ justifyContent: 'flex-end' }}><CopyButton value={typedDataJson(built.data)} label={tr('Copy typed data JSON')} /></div>
                <pre className="mono break" style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{typedDataJson(built.data)}</pre>
              </details>
            </>
          )}
          {!isConnected && <ConnectHint onConnect={onConnect} />}
          {wrongChain && <p className="muted">{tr('The domain is for chain {id}; the wallet is switched to it before signing.', { id: targetChain })}</p>}
          <button className="btn btn-accent" style={{ alignSelf: 'flex-start' }} disabled={!isConnected || !data || busy} onClick={sign}>
            {busy ? tr('Waiting for the wallet…') : wrongChain ? tr('Switch network and sign') : tr('Sign with wallet')}
          </button>
          {result && 'error' in result && <div className="notice notice-danger" role="alert">{result.error}</div>}
        </section>
      )}
      {result && 'signature' in result && (
        <SignatureResult signature={result.signature} onVerify={() => onVerify(verifyQueryOf({ kind: 'typed', text: result.text, hex: false, signature: result.signature, address: result.address }, true))} />
      )}
    </>
  )
}

/** What was signed, as typed: a message (text or hex) or typed data JSON. */
type PayloadInput = Pick<VerifyInput, 'kind' | 'text' | 'hex'>
type PayloadParse = { ok: SignedPayload } | { error: string } | undefined

/** The payload as typed, or what is wrong with it; undefined while nothing is typed. */
function usePayload({ kind, text, hex }: PayloadInput): PayloadParse {
  return useMemo((): PayloadParse => {
    if (!text.trim()) return undefined
    if (kind === 'message') {
      const message = signable(text, hex)
      return message === undefined ? { error: 'Expected 0x hex with an even number of digits.' } : { ok: { kind: 'message', message } }
    }
    try {
      return { ok: { kind: 'typed', data: parseTypedData(text) } }
    } catch (e) {
      return { error: (e as Error).message }
    }
  }, [kind, text, hex])
}

/** The inputs for what was signed, shared by the Verify and Recover tabs. */
function PayloadFields({ input, onChange, payload, idPrefix }: {
  input: PayloadInput
  onChange: (patch: Partial<PayloadInput>) => void
  payload: PayloadParse
  idPrefix: string
}) {
  const tr = useT()
  return (
    <>
      <div className="segmented segmented-sm" role="group" aria-label={tr('What was signed')} style={{ alignSelf: 'flex-start' }}>
        <button type="button" aria-pressed={input.kind === 'message'} onClick={() => onChange({ kind: 'message' })}>{tr('Message')}</button>
        <button type="button" aria-pressed={input.kind === 'typed'} onClick={() => onChange({ kind: 'typed' })}>{tr('Typed data')}</button>
      </div>
      {input.kind === 'message' && (
        <label className="cluster">
          <input type="checkbox" checked={input.hex} onChange={(e) => onChange({ hex: e.target.checked })} />
          <span>{tr('The message is hex bytes')}</span>
        </label>
      )}
      <div className="field">
        <label htmlFor={`${idPrefix}-text`} className="field-label">{input.kind === 'message' ? tr('Message') : tr('Typed data (JSON)')}</label>
        <textarea id={`${idPrefix}-text`} className="input mono" rows={input.kind === 'message' ? 4 : 10} spellCheck={false} value={input.text} onChange={(e) => onChange({ text: e.target.value })} />
      </div>
      {payload && 'error' in payload && <p className="muted" role="alert">{tr(payload.error)}</p>}
    </>
  )
}

/** Recovers the address whose key made a signature, from the signature and what was signed. Nothing is sent. */
function RecoverTab({ query, onQuery }: { query?: SignQuery; onQuery: QueryWriter }) {
  const tr = useT()
  const uid = useId()
  const [input, setInput] = useState(() => verifyInputFrom(query))
  const [result, setResult] = useState<Awaited<ReturnType<typeof recoverSigner>>>()
  const edit = (patch: Partial<VerifyInput>) => setInput({ ...input, ...patch })
  useQuerySync(verifyQueryOf(input, false), onQuery)
  const payload = usePayload(input)
  const signature = input.signature.trim()

  // Recovery is local and quick, so it follows the inputs as they are typed.
  useEffect(() => {
    if (!payload || !('ok' in payload) || !signature) {
      setResult(undefined)
      return
    }
    let live = true
    recoverSigner({ signature, payload: payload.ok }).then((r) => { if (live) setResult(r) })
    return () => { live = false }
  }, [payload, signature])

  return (
    <section className="card card-raised stack" aria-label={tr('Recover the signer')}>
      <PayloadFields input={input} onChange={edit} payload={payload} idPrefix={uid} />
      <div className="field">
        <label htmlFor={`${uid}-sig`} className="field-label">{tr('Signature')}</label>
        <input id={`${uid}-sig`} className="input mono" spellCheck={false} placeholder="0x…" value={input.signature} onChange={(e) => edit({ signature: e.target.value })} />
      </div>
      <p className="subtle">{tr('Works for signatures of plain keys. A smart account signature cannot be recovered: check it on the Verify tab against the account address.')}</p>
      {result && ('error' in result
        ? <div className="notice notice-danger" role="alert">{tr(result.error)}</div>
        : (
          <div className="stack" role="status">
            <ValueRow label={tr('Signer')} value={result.recovered} />
            <ValueRow label={tr('Signed hash')} value={result.hash} />
          </div>
        ))}
    </section>
  )
}

const SIGNER_LABELS: Record<string, string> = {
  eoa: 'a plain key (EOA)', erc1271: 'a contract account (EIP-1271)', erc6492: 'an account deployed by the signature (EIP-6492)',
}

function VerifyTab({ chainId, query, onQuery }: { chainId: number; query?: SignQuery; onQuery: QueryWriter }) {
  const tr = useT()
  const uid = useId()
  const [input, setInput] = useState(() => verifyInputFrom(query))
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Verification>()
  const edit = (patch: Partial<VerifyInput>) => {
    setInput({ ...input, ...patch })
    setResult(undefined)
  }
  useQuerySync(verifyQueryOf(input, true), onQuery)

  const payload = usePayload(input)

  // Typed data is checked on the chain its domain names, when the app has it; anything else on the selected network.
  const domainChain = payload && 'ok' in payload && payload.ok.kind === 'typed' ? domainChainId(payload.ok.data.domain) : undefined
  const checkChain = domainChain !== undefined && V4_BY_ID.has(domainChain) ? domainChain : chainId
  const client = usePublicClient({ chainId: checkChain })
  const address = isAddress(input.address.trim(), { strict: false }) ? getAddress(input.address.trim()) : undefined
  const signature = input.signature.trim()
  const ready = Boolean(payload && 'ok' in payload && address && isHex(signature))

  const verify = async () => {
    if (!payload || !('ok' in payload) || !address || !isHex(signature)) return
    setBusy(true)
    try {
      setResult(await verifySignature({ client, address, signature, payload: payload.ok }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card card-raised stack" aria-label={tr('Verify a signature')}>
      <PayloadFields input={input} onChange={edit} payload={payload} idPrefix={uid} />
      <div className="grid-2">
        <div className="field">
          <label htmlFor={`${uid}-sig`} className="field-label">{tr('Signature')}</label>
          <input id={`${uid}-sig`} className="input mono" spellCheck={false} placeholder="0x…" value={input.signature} onChange={(e) => edit({ signature: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor={`${uid}-addr`} className="field-label">{tr('Signer address')}</label>
          <input id={`${uid}-addr`} className="input mono" spellCheck={false} placeholder="0x…" value={input.address} onChange={(e) => edit({ address: e.target.value })} />
        </div>
      </div>
      <p className="subtle">{tr('A signature that recovers to the address is checked here. Any other is checked on chain {id} (EIP-1271, EIP-6492).', { id: checkChain })}</p>
      <button className="btn btn-accent" style={{ alignSelf: 'flex-start' }} disabled={!ready || busy} onClick={verify}>{busy ? tr('Checking…') : tr('Verify')}</button>
      {result && ('error' in result
        ? <div className="notice notice-danger" role="alert">{result.error}</div>
        : (
          <div className={`notice ${result.valid ? 'notice-success' : 'notice-danger'} stack`} role="status">
            <strong>{result.valid ? tr('Valid signature of {signer}', { signer: tr(SIGNER_LABELS[result.signer]) }) : tr('Not a valid signature of this address')}</strong>
            {result.recovered && (
              <span className="cluster">
                <span>{tr('Recovered signer:')}</span>
                <span className="mono break">{result.recovered}</span>
                <CopyButton value={result.recovered} label={tr('Copy {label}', { label: tr('Recovered signer:') })} />
              </span>
            )}
          </div>
        ))}
    </section>
  )
}

function SplitTab({ query = {}, onQuery }: { query?: SignQuery; onQuery: QueryWriter }) {
  const tr = useT()
  const uid = useId()
  const [text, setText] = useState(query.sig ?? '')
  useQuerySync({ sig: text }, onQuery)
  return (
    <section className="card card-raised stack" aria-label={tr('Split a signature')}>
      <div className="field">
        <label htmlFor={`${uid}-sig`} className="field-label">{tr('Signature (65 bytes, or 64 compact)')}</label>
        <input id={`${uid}-sig`} className="input mono" spellCheck={false} placeholder="0x…" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      {text.trim() && <SignatureParts signature={text} />}
    </section>
  )
}
