import { useState, type CSSProperties, type ReactNode } from 'react'
import { isAddress, type AbiParameter, type Address, type Hex } from 'viem'
import type { AbiSource } from '../../explorer/abi-sources'
import { siblingHints, type Hint } from '../../explorer/nested'
import type { DecodedParam } from '../../explorer/params'
import { useContractName } from '../../hooks/use-contract-name'
import { useAddressColor, useAddressTag } from '../../lib/address-book'
import { useChainScope } from '../../lib/chain-scope'
import { ADDR_ATTR, addrKey } from '../../lib/address-highlight'
import { openAddressEditor } from '../address-tag-editor'
import { CopyButton, Icon, shortHex } from '../ui'
import { AddAbiButton } from './abi-input'
import { useNestedCall } from './nested-context'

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
  if (!source) return <span className="tag">No ABI</span>
  const cls = source === 'guessed' ? 'tag-warning' : source === 'user' || source === 'library' ? 'tag-accent' : ''
  const mine = (source === 'user' || source === 'library') && name
  const title = source === 'guessed' ? 'Name from a public signature database; may be wrong'
    : source === 'library' ? (mine ? `Matched by selector in your ABI "${name}"` : 'Matched by selector in an ABI you saved')
    : source === 'user' ? (mine ? `Your ABI "${name}", chosen for this contract` : 'An ABI you chose for this contract')
    : `ABI from ${SOURCE_LABEL[source]}`
  return (
    <span className={`tag ${cls}`} title={title}>
      {mine ? name : SOURCE_LABEL[source]}
    </span>
  )
}

/**
 * An address with its tools: copy, open in the explorer, and a button to give it a label and a color.
 * With a label the label is shown instead of the address (pointing at it shows the address in a tooltip), and
 * a color tints the text. Pointing at the address underlines every other place that shows it (see
 * `lib/address-highlight.ts`). `compact` leaves out the buttons, for an address inside running text.
 */
export function AddressText({ address, explorer, short = false, compact = false }: { address: Address; explorer?: string; short?: boolean; compact?: boolean }) {
  const chainId = useChainScope()
  const tag = useAddressTag(address, chainId)
  const color = useAddressColor(address, chainId)
  const label = tag?.label
  const text = label ?? (short ? shortHex(address, 8, 6) : address)
  const style: CSSProperties = { gap: 2, display: 'inline-flex', ...(color ? ({ '--addr-c': color } as CSSProperties) : {}) }
  return (
    <span className={`cluster addr ${color ? 'addr-colored' : ''}`} {...{ [ADDR_ATTR]: addrKey(address) }} style={style}>
      <span className={`break addr-text ${label ? 'is-label' : 'mono'}`} title={address}>{text}</span>
      {!compact && <CopyButton value={address} label="Copy address" />}
      {!compact && explorer && (
        <a className="btn btn-ghost btn-sm" href={`${explorer}/address/${address}`} target="_blank" rel="noreferrer" aria-label="Open address in explorer">
          <Icon.external />
        </a>
      )}
      {!compact && (
        <button type="button" className="btn btn-ghost btn-sm addr-tag-btn" aria-label="Label this address" title="Label and color this address" onClick={() => openAddressEditor(address)}>
          <Icon.tag />
        </button>
      )}
    </span>
  )
}

/**
 * An address with the name of the contract when one is known (an explorer's name, a token's name, a proxy's
 * implementation). `lookup` asks for names not yet known; leave it off for lists of arguments.
 */
export function NamedAddress({ address, explorer, short = false, chainId, lookup = true }: {
  address: Address
  explorer?: string
  short?: boolean
  chainId?: number
  lookup?: boolean
}) {
  const { label, title } = useContractName(address, { chainId, lookup })
  return (
    <span className="cluster named-addr">
      <AddressText address={address} explorer={explorer} short={short} />
      {label && <span className="contract-name" title={title}>{label}</span>}
    </span>
  )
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
        <span className="addr-text is-label" title={address}>{label}</span>
      </span>
    </>
  )
}

/** Long hex (bytes) folded to its start and end, with a toggle. */
function LongHex({ value }: { value: string }) {
  const [open, setOpen] = useState(false)
  if (value.length <= 66) return <span className="mono break">{value}</span>
  return (
    <span className="stack" style={{ gap: 'var(--space-1)', alignItems: 'flex-start' }}>
      <span className="mono break">{open ? value : `${value.slice(0, 34)}…${value.slice(-8)}`}</span>
      <span className="cluster">
        <span className="subtle">{(value.length - 2) / 2} bytes</span>
        <button className="link-btn" onClick={() => setOpen(!open)}>{open ? 'Collapse' : 'Expand'}</button>
        <CopyButton value={value} label="Copy bytes" />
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
  const { decoded, noAbi, pending, shaped } = useNestedCall(value, hint)
  return (
    <span className="stack" style={{ gap: 'var(--space-2)', alignItems: 'stretch' }}>
      <LongHex value={value} />
      {decoded && (
        <div className="nested-call">
          <div className="cluster">
            <span className="subtle">Decoded call</span>
            <strong className="mono">{decoded.name}</strong>
            <SourceBadge source={decoded.source} name={decoded.abiName} />
          </div>
          <div className="mono subtle break">{decoded.signature}</div>
          <ParamTable params={decoded.params} explorer={explorer} nested />
        </div>
      )}
      {!decoded && shaped && (
        <span className="cluster subtle">
          {pending ? <><span className="spinner" aria-hidden /> Decoding the call…</>
            : <span>{noAbi ? 'No ABI for the target and no known signature for' : 'Not decoded: no known ABI or signature has the selector'} <span className="mono">{value.slice(0, 10)}</span></span>}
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
    if (value.length === 0) return <span className="subtle">[] (empty)</span>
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
    return <ParamTable params={params} explorer={explorer} nested />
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
  if (params.length === 0) return <span className="subtle">No arguments</span>
  const hints = siblingHints(params)
  return (
    <dl className={`params ${nested ? 'params-nested' : ''}`}>
      {params.map((p, i) => (
        <div key={i} className={`param-row ${p.type.startsWith('tuple') || p.type.endsWith(']') ? 'param-row-block' : ''}`}>
          <dt>
            <span className="param-name">{p.name}</span>
            <span className="subtle mono"> {p.type}{p.indexed ? ' indexed' : ''}</span>
          </dt>
          <dd><Value value={p.value} type={p.type} components={p.components} explorer={explorer} hint={hints[i]} /></dd>
        </div>
      ))}
    </dl>
  )
}
