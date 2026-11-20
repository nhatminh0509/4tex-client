import { useState, type CSSProperties, type ReactNode } from 'react'
import { isAddress, type AbiParameter, type Address, type Hex } from 'viem'
import type { AbiSource } from '../../explorer/abi-sources'
import { siblingHints, type Hint } from '../../explorer/nested'
import type { DecodedParam } from '../../explorer/params'
import { useContractName } from '../../hooks/use-contract-name'
import { useAddressColor, useAddressTag } from '../../lib/address-book'
import { useChainScope } from '../../lib/chain-scope'
import { ADDR_ATTR, addrKey } from '../../lib/address-highlight'
import { plural, t, useT } from '../../lib/i18n'
import { openAddressEditor, usePageOnlyTags } from '../address-tag-editor'
import { CopyButton, Icon, shortHex, useDismissable } from '../ui'
import { lowerAddress } from '../../lib/address-case'
import { addressHref } from '../../lib/hash-route'
import { AddAbiButton } from './abi-input'
import { NestedLevelProvider, useNestedCall, useNestedLevel, useNestedManual } from './nested-context'
import type { Decoded } from '../../explorer/decode'

const SOURCE_LABEL: Record<AbiSource, string> = {
  user: 'Your ABI',
  library: 'Your ABIs',
  'built-in': 'Built-in',
  sourcify: 'Sourcify',
  blockscout: 'Blockscout',
  etherscan: 'Etherscan',
  guessed: 'Guessed',
}

/**
 * Where a decoding came from. For an ABI of yours (`user`: chosen for the contract; `library`: matched by
 * selector) the badge shows that ABI's name when it is known.
 */
export function SourceBadge({ source, name }: { source?: AbiSource; name?: string }) {
  const tr = useT()
  if (!source) return <span className="tag">{tr('No ABI')}</span>
  const cls = source === 'guessed' ? 'tag-warning' : source === 'user' || source === 'library' ? 'tag-accent' : ''
  const mine = (source === 'user' || source === 'library') && name
  const title = source === 'guessed' ? tr('Name from a public signature database; may be wrong')
    : source === 'library' ? (mine ? tr('Matched by selector in your ABI "{name}"', { name }) : tr('Matched by selector in an ABI you saved'))
    : source === 'user' ? (mine ? tr('Your ABI "{name}", chosen for this contract', { name }) : tr('An ABI you chose for this contract'))
    : tr('ABI from {source}', { source: tr(SOURCE_LABEL[source]) })
  return (
    <span className={`tag ${cls}`} title={title}>
      {mine ? name : tr(SOURCE_LABEL[source])}
    </span>
  )
}

/**
 * An address with its tools: copy and open in the explorer, beside its name. The name is a button: clicking it
 * opens a popover with the full address, a link to its address page, and a button to give it a label and a
 * color. With a label the label
 * is shown instead of the address, and a color tints the text. Pointing at the address underlines every other
 * place that shows it (see `lib/address-highlight.ts`). `compact` shows only the name, for an address inside running text.
 */
export function AddressText({ address, explorer, short = false, compact = false, name }: { address: Address; explorer?: string; short?: boolean; compact?: boolean; name?: string }) {
  const tr = useT()
  const chainId = useChainScope()
  const pageOnly = usePageOnlyTags()
  const tag = useAddressTag(address, chainId)
  const color = useAddressColor(address, chainId)
  const menu = useDismissable<HTMLSpanElement>()
  // Your own label comes first, then the contract's name (`name`), then the address itself.
  const label = tag?.label ?? name
  const shown = lowerAddress(address)
  const text = label ?? (short ? shortHex(shown, 8, 6) : shown)
  const style: CSSProperties = { gap: 2, display: 'inline-flex', ...(color ? ({ '--addr-c': color } as CSSProperties) : {}) }
  const nameText = <span className={`break addr-text ${label ? 'is-label' : 'mono'}`}>{text}</span>
  if (compact) {
    return (
      <span className={`cluster addr ${color ? 'addr-colored' : ''}`} {...{ [ADDR_ATTR]: addrKey(address) }} style={style} title={shown}>{nameText}</span>
    )
  }
  return (
    <span className={`cluster addr ${color ? 'addr-colored' : ''}`} {...{ [ADDR_ATTR]: addrKey(address) }} style={style}>
      <span className="popover-anchor" ref={menu.ref}>
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>{nameText}</button>
        {menu.open && (
          <div className="popover" role="dialog" aria-label={tr('Address')}>
            <span className="mono break">{shown}</span>
            {chainId !== undefined && (
              <a className="btn btn-outline" href={addressHref(address, chainId)} onClick={() => menu.setOpen(false)}>{tr('View address page')}</a>
            )}
            {explorer && (
              <a className="btn btn-outline" href={`${explorer}/address/${shown}`} target="_blank" rel="noreferrer" onClick={() => menu.setOpen(false)}>{tr('View on explorer')}</a>
            )}
            <button type="button" className="btn btn-outline" onClick={() => { menu.setOpen(false); openAddressEditor(address, pageOnly) }}>{tr('Label this address')}</button>
          </div>
        )}
      </span>
      <CopyButton value={shown} label={tr('Copy address')} />
      {explorer && (
        <a className="btn btn-ghost btn-sm" href={`${explorer}/address/${shown}`} target="_blank" rel="noreferrer" aria-label={tr('Open address in explorer')}>
          <Icon.external />
        </a>
      )}
    </span>
  )
}

/**
 * An address shown by the name of the contract when one is known (an explorer's name, a token's name, a proxy's
 * implementation), in place of the address; the address stays in the tooltip. `lookup` asks for names not yet
 * known; leave it off for lists of arguments.
 */
export function NamedAddress({ address, explorer, short = false, chainId, lookup = true }: {
  address: Address
  explorer?: string
  short?: boolean
  chainId?: number
  lookup?: boolean
}) {
  const { label } = useContractName(address, { chainId, lookup })
  return <AddressText address={address} explorer={explorer} short={short} name={label} />
}

/** The contract's name when known, else `fallback`: for running text where the full address would not fit. */
export function ContractNameOr({ address, fallback, chainId, prefix }: { address: Address; fallback?: string; chainId?: number; prefix?: ReactNode }) {
  const scope = useChainScope()
  const tag = useAddressTag(address, scope)
  const color = useAddressColor(address, scope)
  const { label: contractName } = useContractName(address, { chainId })
  // Your own label comes first, then the contract's name, then `fallback`; with none of them, nothing (not even `prefix`).
  const label = tag?.label ?? contractName ?? fallback
  if (!label) return null
  const style: CSSProperties = { display: 'inline-flex', ...(color ? ({ '--addr-c': color } as CSSProperties) : {}) }
  return (
    <>
      {prefix}
      <span className={`addr ${color ? 'addr-colored' : ''}`} {...{ [ADDR_ATTR]: addrKey(address) }} style={style}>
        <span className="addr-text is-label" title={lowerAddress(address)}>{label}</span>
      </span>
    </>
  )
}

/** A decoded nested call. `collapsible` shows it as a section that can be folded. */
function NestedCallView({ decoded, explorer, collapsible }: { decoded: Decoded; explorer?: string; collapsible: boolean }) {
  const tr = useT()
  const head = (
    <>
      <span className="subtle">{tr('Decoded call')}</span>
      <strong className="mono">{decoded.name}</strong>
      <SourceBadge source={decoded.source} name={decoded.abiName} />
    </>
  )
  const body = (
    <>
      <div className="mono subtle break">{decoded.signature}</div>
      <ParamTable params={decoded.params} explorer={explorer} nested />
    </>
  )
  if (!collapsible) return <div className="nested-call"><div className="cluster">{head}</div>{body}</div>
  return (
    <details className="nested-call" open>
      <summary className="cluster nested-call-head">{head}</summary>
      {body}
    </details>
  )
}

/** Long hex (bytes) folded to its start and end, with a toggle. */
function LongHex({ value }: { value: string }) {
  const tr = useT()
  const [open, setOpen] = useState(false)
  if (value.length <= 66) return <span className="mono break">{value}</span>
  return (
    <span className="stack" style={{ gap: 'var(--space-1)', alignItems: 'flex-start' }}>
      <span className="mono break">{open ? value : `${value.slice(0, 34)}…${value.slice(-8)}`}</span>
      <span className="cluster">
        <span className="subtle">{tr('{count} bytes', { count: (value.length - 2) / 2 })}</span>
        <button className="link-btn" onClick={() => setOpen(!open)}>{open ? tr('Collapse') : tr('Expand')}</button>
        <CopyButton value={value} label={tr('Copy bytes')} />
      </span>
    </span>
  )
}

/**
 * Bytes that are calldata for another call (a `makeCalls` payload, a multicall entry, a bundle element) are
 * also decoded by selector, using the ABI of the contract they are sent to when the sibling parameters say
 * which one it is. Decoding recurses, so a call carrying calls is shown as a tree.
 */
function BytesValue({ value, hint, explorer }: { value: Hex; hint?: Address; explorer?: string }) {
  const tr = useT()
  const manual = useNestedManual()
  const level = useNestedLevel()
  const [requested, setRequested] = useState(false)
  // In manual mode the first nested level decodes by itself; deeper calls wait for "Decode".
  const active = !manual || level === 0 || requested
  const { decoded, noAbi, pending, shaped } = useNestedCall(value, hint, active)
  return (
    <span className="stack" style={{ gap: 'var(--space-2)', alignItems: 'stretch' }}>
      <LongHex value={value} />
      {decoded && (
        <NestedLevelProvider level={level + 1}>
          <NestedCallView decoded={decoded} explorer={explorer} collapsible={manual} />
        </NestedLevelProvider>
      )}
      {!decoded && manual && shaped && !active && (
        <span><button className="btn btn-sm btn-soft" onClick={() => setRequested(true)}>{tr('Decode')}</button></span>
      )}
      {!decoded && shaped && active && (
        <span className="cluster subtle">
          {pending ? <><span className="spinner" aria-hidden /> {tr('Decoding the call…')}</>
            : <span>{noAbi ? tr('No ABI for the target and no known signature for') : tr('Not decoded: no known ABI or signature has the selector')} <span className="mono">{value.slice(0, 10)}</span></span>}
          {!pending && hint && <AddAbiButton address={hint} force />}
        </span>
      )}
    </span>
  )
}

/** Renders one ABI value: addresses, numbers, bytes, arrays and tuples (recursively). `hint` is the likely call target of bytes. */
export function Value({ value, type, components, explorer, hint }: {
  value: unknown
  type: string
  components?: readonly AbiParameter[]
  explorer?: string
  hint?: Hint
}): ReactNode {
  if (type.endsWith(']') && Array.isArray(value)) {
    const inner = type.slice(0, type.lastIndexOf('['))
    if (value.length === 0) return <span className="subtle">{t('[] (empty)')}</span>
    return (
      <ol className="value-list" start={0}>
        {value.map((v, i) => <li key={i}><Value value={v} type={inner} components={components} explorer={explorer} hint={Array.isArray(hint) ? hint[i] : hint} /></li>)}
      </ol>
    )
  }
  if (type === 'tuple' && value && typeof value === 'object') {
    const rec = value as Record<string, unknown> & unknown[]
    const params = (components ?? []).map((c, i) => ({
      name: c.name || `[${i}]`, type: c.type, value: c.name && c.name in rec ? rec[c.name] : rec[i],
      components: 'components' in c ? (c.components as readonly AbiParameter[]) : undefined,
    }))
    // A tuple folds to its header, so a struct with many fields takes one line until it is opened.
    return (
      <details className="tuple-fold" open>
        <summary className="cluster tuple-fold-head"><span className="tag">tuple</span><span className="subtle">{plural(params.length, '{count} field', '{count} fields')}</span></summary>
        <ParamTable params={params} explorer={explorer} nested />
      </details>
    )
  }
  if (type === 'address' && typeof value === 'string' && isAddress(value)) return <NamedAddress address={value} explorer={explorer} lookup={false} />
  if (typeof value === 'bigint') return <span className="num break">{value.toString()}</span>
  if (typeof value === 'boolean') return <span className="mono">{String(value)}</span>
  if (type === 'bytes' && typeof value === 'string' && value.startsWith('0x')) {
    return <BytesValue value={value as Hex} hint={typeof hint === 'string' ? hint : undefined} explorer={explorer} />
  }
  if (typeof value === 'string' && value.startsWith('0x')) return <LongHex value={value} />
  if (typeof value === 'string') return <span className="break">{JSON.stringify(value)}</span>
  return <span className="mono break">{String(value)}</span>
}

export function ParamTable({ params, explorer, nested = false }: { params: DecodedParam[]; explorer?: string; nested?: boolean }) {
  const tr = useT()
  if (params.length === 0) return <span className="subtle">{tr('No arguments')}</span>
  const hints = siblingHints(params)
  return (
    <dl className={`params ${nested ? 'params-nested' : ''}`}>
      {params.map((p, i) => (
        <div key={i} className={`param-row ${p.type.startsWith('tuple') || p.type.endsWith(']') ? 'param-row-block' : ''}`}>
          <dt>
            <span className="param-name">{p.name}</span>
            <span className="subtle mono"> {p.type}{p.indexed ? ` ${tr('indexed')}` : ''}</span>
          </dt>
          <dd><Value value={p.value} type={p.type} components={p.components} explorer={explorer} hint={hints[i]} /></dd>
        </div>
      ))}
    </dl>
  )
}
