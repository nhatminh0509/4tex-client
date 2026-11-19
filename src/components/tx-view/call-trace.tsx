import { useState } from 'react'
import { formatEther, zeroAddress } from 'viem'
import type { DecodedFrame } from '../../explorer/trace'
import { formatFrame } from '../../v4/errors'
import { useT } from '../../lib/i18n'
import { Icon, UsdValue, groupDigits } from '../ui'
import { AddressText, NamedAddress, ParamTable, SourceBadge } from './value-view'
import { AddAbiButton } from './abi-input'

/** Opens frames up to this depth at first; deeper frames render only when opened. */
const OPEN_DEPTH = 2

function Frame({ frame, explorer, nativeSymbol }: { frame: DecodedFrame; explorer?: string; nativeSymbol: string }) {
  const tr = useT()
  const [open, setOpen] = useState(frame.depth < OPEN_DEPTH)
  const [details, setDetails] = useState(false)
  const reverted = Boolean(frame.error)
  const label = frame.call?.name ?? (frame.input === '0x' ? tr('(transfer)') : frame.input.length >= 10 ? frame.input.slice(0, 10) : tr('fallback'))
  return (
    <li className={`trace-node ${reverted ? 'is-reverted' : ''}`}>
      <div className="trace-row">
        {frame.calls.length > 0 ? (
          <button className="trace-toggle" aria-expanded={open} aria-label={open ? tr('Collapse calls') : tr('Expand calls')} onClick={() => setOpen(!open)}>
            <Icon.chevronDown />
          </button>
        ) : <span className="trace-toggle-spacer" />}
        <span className="tag">{frame.type}</span>
        {frame.to ? <NamedAddress address={frame.to} explorer={explorer} short /> : <span className="subtle">{tr('new contract')}</span>}
        <button className="link-btn mono" onClick={() => setDetails(!details)} aria-expanded={details}>{label}</button>
        {frame.call && <SourceBadge source={frame.call.source} name={frame.call.abiName} />}
        {frame.input !== '0x' && !frame.type.startsWith('CREATE') && <AddAbiButton address={frame.to} decodedBy={frame.call?.source} />}
        {frame.value > 0n && <span className="tag tag-accent num">{formatEther(frame.value)} {nativeSymbol}</span>}
        {reverted && <span className="tag tag-danger">{frame.error}</span>}
        {frame.gasUsed !== undefined && <span className="subtle num">{tr('gas')} {frame.gasUsed.toLocaleString('en-US')}</span>}
      </div>
      {details && (
        <div className="trace-details stack">
          <div className="subtle">{tr('from')} <AddressText address={frame.from} short compact />{frame.call && <> · <span className="mono">{frame.call.signature}</span></>}</div>
          {frame.call ? <ParamTable params={frame.call.params} explorer={explorer} /> : <div className="mono break">{frame.input}</div>}
          {frame.outputParams && <><div className="field-label">{tr('Returned')}</div><ParamTable params={frame.outputParams} explorer={explorer} /></>}
          {!frame.outputParams && frame.output && !reverted && <><div className="field-label">{tr('Returned (raw)')}</div><div className="mono break">{frame.output}</div></>}
        </div>
      )}
      {reverted && (frame.revert?.length || frame.revertReason) && (
        <div className="trace-revert mono break">
          {frame.revert?.length ? formatFrame(frame.revert[frame.revert.length - 1]) : frame.revertReason}
        </div>
      )}
      {open && frame.calls.length > 0 && (
        <ul className="trace-children">
          {frame.calls.map((c) => <Frame key={c.id} frame={c} explorer={explorer} nativeSymbol={nativeSymbol} />)}
        </ul>
      )}
    </li>
  )
}

export function CallTrace({ root, explorer, nativeSymbol }: { root: DecodedFrame; explorer?: string; nativeSymbol: string }) {
  return (
    <ul className="trace-tree">
      <Frame frame={root} explorer={explorer} nativeSymbol={nativeSymbol} />
    </ul>
  )
}

/** Every call the transaction makes below its top-level call, in call order. */
export function internalCalls(root: DecodedFrame): DecodedFrame[] {
  const out: DecodedFrame[] = []
  const walk = (frame: DecodedFrame) => {
    for (const c of frame.calls) {
      out.push(c)
      walk(c)
    }
  }
  walk(root)
  return out
}

/** The ETH transfers the transaction makes, laid out like the token transfers: who sent how much to whom. */
export function InternalCalls({ chainId, calls, explorer, nativeSymbol }: { chainId: number; calls: DecodedFrame[]; explorer?: string; nativeSymbol: string }) {
  const tr = useT()
  return (
    <ul className="xfer-list">
      {calls.map((c) => (
        <li key={c.id} className="xfer">
          <span className="xfer-part xfer-from"><span className="xfer-label">{tr('From')}</span><AddressText address={c.from} explorer={explorer} short /></span>
          <span className="xfer-part xfer-to"><span className="xfer-label">{tr('To')}</span>{c.to ? <AddressText address={c.to} explorer={explorer} short /> : <span className="subtle">{tr('new contract')}</span>}</span>
          <span className="xfer-part xfer-for">
            <span className="xfer-label">{tr('For')}</span>
            <span className="num">{groupDigits(formatEther(c.value))}</span>
            <UsdValue chainId={chainId} token={zeroAddress} amount={formatEther(c.value)} paren />
            <span>{nativeSymbol}</span>
            {c.error && <span className="tag tag-danger">{c.error}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}
