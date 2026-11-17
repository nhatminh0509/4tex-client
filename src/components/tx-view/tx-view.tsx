import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { formatEther, formatGwei, formatUnits, getAddress, isAddressEqual, size, sliceHex, type Address, type Hex } from 'viem'
import { getV4Chain } from '../../v4/chains'
import { formatFrame, type RevertFrame } from '../../v4/errors'
import { navigate } from '../../lib/hash-route'
import { confirmationsOf, parseTxHash } from '../../explorer/load-tx'
import type { RouterCommand } from '../../router/decode-commands'
import type { ResolvedAbi } from '../../explorer/resolve-abi'
import type { DecodedFrame } from '../../explorer/trace'
import { useTxDetails, type TxDetails } from '../../hooks/use-tx-details'
import { CopyButton, Icon, TokenAvatar, shortHex } from '../ui'
import { AbiInput, AddAbiButton, AddAbiProvider } from './abi-input'
import { CallTrace, InternalCalls, internalCalls } from './call-trace'
import { MoneyFlow } from './money-flow'
import { movesEth } from '../../explorer/money-flow'
import { LogsTab, TokenTransfers } from './event-list'
import { NestedDecodeProvider } from './nested-context'
import type { Decoded } from '../../explorer/decode'
import { AddressText, ContractNameOr, NamedAddress, ParamTable, SourceBadge, Value } from './value-view'
import { siblingHints } from '../../explorer/nested'
import { lowerAddress } from '../../lib/address-case'
import { clearPageTags } from '../../lib/address-book'
import { PageTagsContext } from '../address-tag-editor'

type Tab = 'overview' | 'flow' | 'logs' | 'trace' | 'abi'

export function TxView({ chainId, hash }: { chainId: number; hash?: Hex }) {
  const [text, setText] = useState(hash ?? '')
  const [touched, setTouched] = useState(false)
  useEffect(() => { setText(hash ?? ''); setTouched(false) }, [hash])
  const parsed = parseTxHash(text)
  const v4 = getV4Chain(chainId)
  const details = useTxDetails(chainId, hash)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (parsed) navigate({ view: 'tx', hash: parsed, chainId })
  }

  return (
    <>
      <form className="tx-search-bar" onSubmit={submit} role="search">
        <label className="sr-only" htmlFor="txhash">Transaction hash on {v4.chain.name}</label>
        <input
          id="txhash" className="input mono" spellCheck={false} autoComplete="off"
          placeholder={`Search by transaction hash on ${v4.chain.name}`}
          value={text} onChange={(e) => setText(e.target.value)} aria-invalid={touched && !parsed}
        />
        <button className="btn btn-accent" type="submit">View</button>
      </form>
      {touched && !parsed && <span className="field-error">Enter a 32-byte transaction hash (0x followed by 64 hex characters).</span>}
      <div className="tx-page-head">
        <h1>Transaction Details</h1>
        <span className="tag">{v4.chain.name}</span>
        {hash && (
          <span className="cluster" style={{ marginLeft: 'auto' }}>
            {details.updatedAt > 0 && (
              <span className="subtle" title="A mined transaction is kept for 5 minutes, then loaded again. Refresh loads it now and asks the ABI and name sources again.">
                Updated {new Date(details.updatedAt).toLocaleTimeString()}
              </span>
            )}
            <button className="btn btn-sm" onClick={details.refresh} disabled={details.isFetching} aria-label="Refresh transaction">
              {details.isFetching ? <span className="spinner" aria-hidden /> : <Icon.refresh />} Refresh
            </button>
          </span>
        )}
      </div>
      {hash ? <TxBody key={`${chainId}:${hash}`} chainId={chainId} hash={hash} details={details} />
        : <div className="card muted">Paste a transaction hash above to see its details.</div>}
    </>
  )
}

function TxBody({ chainId, hash, details }: { chainId: number; hash: Hex; details: ReturnType<typeof useTxDetails> }) {
  const [tab, setTab] = useState<Tab>('overview')
  // Labels chosen "this transaction only" last until this transaction is left, or another one is shown.
  useEffect(() => clearPageTags, [chainId, hash])
  const v4 = getV4Chain(chainId)
  const explorer = v4.chain.blockExplorers?.default.url
  const nativeSymbol = v4.chain.nativeCurrency.symbol
  const { tx, trace } = details

  if (tx.isPending) return <div className="card muted cluster" role="status"><span className="spinner" aria-hidden /> Reading the transaction and fetching ABIs</div>
  if (tx.error) {
    return (
      <div className="notice notice-danger" role="alert">
        Could not read the transaction from the RPC: {tx.error.message.split('\n')[0]}{' '}
        <button className="link-btn" onClick={() => tx.refetch()}>Retry</button>
      </div>
    )
  }
  const data = tx.data!
  const { loaded } = data
  if (loaded.kind === 'invalid') return <div className="notice notice-danger">That is not a transaction hash.</div>
  if (loaded.kind === 'not-found') {
    return <div className="notice notice-warning" role="status">Sorry, we are unable to locate this transaction hash ({shortHex(hash, 10, 8)}) on {v4.chain.name}. Check the network selector.</div>
  }
  if (loaded.kind === 'pending') {
    return <div className="notice notice-info cluster" role="status"><span className="spinner" aria-hidden /> Pending: not mined yet. This page checks again every few seconds.</div>
  }

  const logs = data.decoded?.logs ?? []
  const traceRoot = trace.data?.status === 'ok' ? trace.data.root : undefined
  const traceContracts = trace.data?.status === 'ok' ? trace.data.contracts : {}
  const contracts: Record<Address, ResolvedAbi> = { ...(data.decoded?.contracts ?? {}), ...traceContracts }
  const missingAbi = Object.values(contracts).filter((c) => !c.abi).length
  const tabs: { id: Tab; label: ReactNode }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'flow', label: 'Money flow' },
    { id: 'logs', label: <>Logs ({logs.length})</> },
    { id: 'trace', label: 'Trace' },
    { id: 'abi', label: <>Contracts &amp; ABI{missingAbi > 0 && <span className="tab-dot" title={`${missingAbi} without ABI`}>{missingAbi}</span>}</> },
  ]

  // Only contracts this transaction touched and that no source could give an ABI for get "+ Add ABI".
  const hasAbi = (a: Address) => {
    const r = contracts[getAddress(a)]
    return !r || Boolean(r.abi)
  }

  return (
    <PageTagsContext.Provider value>
    <AddAbiProvider chainId={chainId} hasAbi={hasAbi}>
     <NestedDecodeProvider chainId={chainId} contracts={contracts} manual>
      <nav className="tx-tabs" role="tablist" aria-label="Transaction sections">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>{t.label}</button>
        ))}
        {tx.isFetching && <span className="spinner" aria-label="Refreshing" style={{ marginLeft: 'auto' }} />}
      </nav>
      {data.decodeError && <div className="notice notice-warning" role="alert">Decoding failed: {data.decodeError}. Check the ABIs you pasted in the Contracts &amp; ABI tab.</div>}
      {tab === 'overview' && <Overview chainId={chainId} data={data} explorer={explorer} nativeSymbol={nativeSymbol} latestBlock={details.latestBlock} traceRevert={traceRoot?.error ? traceRoot.revert : undefined} traceRoot={traceRoot} />}
      {tab === 'flow' && <MoneyFlow data={data} traceRoot={traceRoot} sender={getAddress(loaded.tx.from)} explorer={explorer} nativeSymbol={nativeSymbol} />}
      {tab === 'logs' && <LogsTab logs={logs} explorer={explorer} />}
      {tab === 'trace' && <TraceTab details={details} explorer={explorer} nativeSymbol={nativeSymbol} />}
      {tab === 'abi' && <ContractsTab chainId={chainId} contracts={contracts} explorer={explorer} />}
     </NestedDecodeProvider>
    </AddAbiProvider>
    </PageTagsContext.Provider>
  )
}

function Row({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <div className="ov-row">
      <div className="ov-label">
        {help && <span className="ov-help" title={help} aria-label={help} role="img"><Icon.help /></span>}
        <span>{label}:</span>
      </div>
      <div className="ov-value">{children}</div>
    </div>
  )
}

function timeAgo(seconds: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - seconds))
  if (s < 60) return `${s} secs ago`
  if (s < 3600) return `${Math.floor(s / 60)} mins ago`
  if (s < 86400) return `${Math.floor(s / 3600)} hrs ${Math.floor((s % 3600) / 60)} mins ago`
  return `${Math.floor(s / 86400)} days ${Math.floor((s % 86400) / 3600)} hrs ago`
}

const utc = (seconds: number) => new Date(seconds * 1000).toUTCString().replace('GMT', '+UTC')
const trimNum = (s: string) => (s.includes('.') ? s.replace(/\.?0+$/, '') : s)

function ContractLabel({ chainId, address, explorer, resolved, call }: {
  chainId: number
  address: Address
  explorer?: string
  resolved?: ResolvedAbi
  /** The transaction's decoded call: when an ABI of yours decoded it there is nothing left to add. */
  call?: Decoded
}) {
  // A contract with no ABI of its own whose call was matched by selector in your library shows that ABI.
  const matchedByLibrary = !resolved?.source && call?.source === 'library'
  return (
    <span className="cluster">
      <span className="tag" title="Contract">Contract</span>
      <NamedAddress address={address} chainId={chainId} explorer={explorer} lookup={Boolean(resolved)} />
      {resolved && (matchedByLibrary
        ? <SourceBadge source="library" name={call?.abiName} />
        : <SourceBadge source={resolved.source} name={resolved.abiName} />)}
      {resolved && <AddAbiButton address={address} decodedBy={call?.source} />}
    </span>
  )
}

/** One-line summary of what the sender did, from its own token and native flows (explorer "Transaction Action"). */
function TxAction({ chainId, data, nativeSymbol }: { chainId: number; data: TxDetails; nativeSymbol: string }) {
  if (data.loaded.kind !== 'mined') return null
  const { tx, receipt } = data.loaded
  const call = data.decoded?.call
  const transfers = data.transfers ?? []
  const tokens = data.tokens ?? {}
  const user = tx.from
  const amount = (token: Address, value: bigint) => {
    const m = tokens[token]
    return { text: m?.decimals !== undefined ? trimNum(formatUnits(value, m.decimals)) : value.toString(), symbol: m?.symbol ?? shortHex(lowerAddress(token)), token }
  }
  const sent = transfers.find((t) => isAddressEqual(t.from, user))
  const got = transfers.find((t) => isAddressEqual(t.to, user))
  const paid = sent ? amount(sent.token, sent.value) : tx.value > 0n ? { text: trimNum(formatEther(tx.value)), symbol: nativeSymbol, token: undefined } : undefined
  const recv = got ? amount(got.token, got.value) : undefined

  if (receipt.status === 'success' && paid && recv && paid.token !== recv.token) {
    return (
      <span className="tx-action">
        <span className="tx-action-verb">Swap</span>
        <strong className="num">{paid.text}</strong> {paid.token ? <TokenAvatar chainId={chainId} symbol={paid.symbol} address={paid.token} size={16} /> : null}<span>{paid.symbol}</span>
        <span className="muted">For</span>
        <strong className="num">{recv.text}</strong> <TokenAvatar chainId={chainId} symbol={recv.symbol} address={recv.token} size={16} /><span>{recv.symbol}</span>
        {tx.to && <ContractNameOr address={getAddress(tx.to)} chainId={chainId} prefix={<span className="muted">via</span>} />}
      </span>
    )
  }
  if (!tx.to) return <span className="tx-action"><span className="tx-action-verb">Create</span> contract</span>
  if (tx.input === '0x') return <span className="tx-action"><span className="tx-action-verb">Transfer</span><strong className="num">{trimNum(formatEther(tx.value))}</strong> {nativeSymbol}</span>
  return (
    <span className="tx-action">
      <span className="tx-action-verb">Call</span>
      <strong className="mono">{call?.name ?? sliceHex(tx.input, 0, 4)}</strong>
      <span className="muted">Method by</span><AddressText address={tx.from} short compact />
      <span className="muted">on</span><ContractNameOr address={getAddress(tx.to)} chainId={chainId} fallback={shortHex(lowerAddress(tx.to), 8, 6)} />
    </span>
  )
}

function Overview({ chainId, data, explorer, nativeSymbol, traceRevert, traceRoot, latestBlock }: {
  chainId: number
  data: TxDetails
  /** The newest block when the page was loaded, for the confirmation count. */
  latestBlock?: bigint
  explorer?: string
  nativeSymbol: string
  /** Revert frames from the call trace, when loaded: exact, unlike the replay. */
  traceRevert?: RevertFrame[]
  /** The call tree, when loaded: its calls below the top level are the internal transactions. */
  traceRoot?: DecodedFrame
}) {
  const [more, setMore] = useState(false)
  if (data.loaded.kind !== 'mined') return null
  const { tx, receipt, block } = data.loaded
  const ok = receipt.status === 'success'
  const fee = receipt.gasUsed * receipt.effectiveGasPrice
  const baseFee = block?.baseFeePerGas ?? undefined
  const confirmations = confirmationsOf(latestBlock, receipt.blockNumber)
  const ts = block ? Number(block.timestamp) : undefined
  const transfers = data.transfers ?? []
  const contracts = data.decoded?.contracts ?? {}
  const ethTransfers = traceRoot ? internalCalls(traceRoot).filter(movesEth) : []

  return (
    <>
      <p className="subtle" style={{ margin: 0 }}>Data from {data.loaded.source === 'RPC' ? 'the RPC' : data.loaded.source}.</p>
      <section className="card ov-card">
        <Row label="Transaction Hash" help="A unique identifier generated whenever a transaction is executed.">
          <span className="cluster"><span className="mono break">{tx.hash}</span><CopyButton value={tx.hash} label="Copy transaction hash" />
            {explorer && <a className="btn btn-ghost btn-sm" href={`${explorer}/tx/${tx.hash}`} target="_blank" rel="noreferrer" aria-label="Open in the chain's explorer"><Icon.external /></a>}
          </span>
        </Row>
        <Row label="Status" help="The status of the transaction.">
          <div className="stack" style={{ gap: 'var(--space-2)' }}>
            <span className={`status-pill ${ok ? 'is-ok' : 'is-fail'}`}>{ok ? <Icon.check /> : <Icon.fail />}{ok ? 'Success' : 'Fail'}</span>
            {!ok && <RevertReason frames={traceRevert?.length ? traceRevert : data.revert} note={data.revertNote} fromTrace={Boolean(traceRevert?.length)} />}
          </div>
        </Row>
        <Row label="Block" help="Number of the block in which the transaction is recorded.">
          <span className="cluster">
            {explorer ? <a className="num" href={`${explorer}/block/${receipt.blockNumber}`} target="_blank" rel="noreferrer">{receipt.blockNumber.toString()}</a> : <span className="num">{receipt.blockNumber.toString()}</span>}
            {confirmations !== undefined && <span className="tag num">{confirmations.toLocaleString('en-US')} Block Confirmations</span>}
          </span>
        </Row>
        <Row label="Timestamp" help="The date and time at which the transaction was produced.">
          {ts !== undefined ? <span className="cluster" style={{ gap: 6 }}><Icon.clock /><span>{timeAgo(ts)} ({utc(ts)})</span></span> : <span className="muted">n/a</span>}
        </Row>

        <div className="ov-sep" />
        <Row label="Transaction Action" help="Highlighted events of the transaction.">
          <TxAction chainId={chainId} data={data} nativeSymbol={nativeSymbol} />
        </Row>

        <div className="ov-sep" />
        <Row label="From" help="The sending party of the transaction.">
          <AddressText address={tx.from} explorer={explorer} />
        </Row>
        <Row label={tx.to ? 'Interacted With (To)' : 'To'} help="The receiving party of the transaction (could be a contract address).">
          {tx.to ? <ContractLabel chainId={chainId} address={getAddress(tx.to)} explorer={explorer} resolved={tx.input === '0x' ? undefined : contracts[getAddress(tx.to)]} call={data.decoded?.call} />
            : receipt.contractAddress ? <span className="cluster"><span className="muted">[Contract</span><AddressText address={receipt.contractAddress} explorer={explorer} /><span className="muted">Created]</span></span>
            : <span className="muted">n/a</span>}
        </Row>

        {ethTransfers.length > 0 && (
          <>
            <div className="ov-sep" />
            {/* The ETH transfers the contracts made, placed as an explorer places them; every call is in the Trace tab. */}
            <Row label={`Internal Transactions: ${ethTransfers.length}`} help="ETH transfers made by the contracts during the transaction. Every call is in the Trace tab.">
              <InternalCalls calls={ethTransfers} explorer={explorer} nativeSymbol={nativeSymbol} />
            </Row>
          </>
        )}

        {transfers.length > 0 && (
          <>
            <div className="ov-sep" />
            <Row label={`ERC-20 Tokens Transferred: ${transfers.length}`} help="List of ERC-20 tokens transferred in the transaction.">
              <TokenTransfers chainId={chainId} transfers={transfers} tokens={data.tokens ?? {}} explorer={explorer} />
            </Row>
          </>
        )}

        <div className="ov-sep" />
        <Row label="Value" help="The value being transacted in the native currency.">
          <span className="num">{trimNum(formatEther(tx.value))} {nativeSymbol}</span>
        </Row>
        <Row label="Transaction Fee" help="Amount paid to process this transaction in the native currency.">
          <span className="num">{trimNum(formatEther(fee))} {nativeSymbol}</span>
        </Row>
        <Row label="Gas Price" help="Cost per unit of gas spent for the transaction.">
          <span className="num">{trimNum(formatGwei(receipt.effectiveGasPrice))} Gwei <span className="muted">({trimNum(formatEther(receipt.effectiveGasPrice))} {nativeSymbol})</span></span>
        </Row>

        {more && (
          <>
            <div className="ov-sep" />
            <Row label="Gas Limit & Usage by Txn" help="Maximum amount of gas allocated for the transaction and the amount eventually used.">
              <span className="num">{tx.gas.toLocaleString('en-US')} <span className="muted">|</span> {receipt.gasUsed.toLocaleString('en-US')} ({(Number(receipt.gasUsed * 10_000n / (tx.gas || 1n)) / 100).toFixed(2)}%)</span>
            </Row>
            {(baseFee !== undefined || tx.maxFeePerGas !== undefined) && (
              <Row label="Gas Fees" help="Base fee per gas, and the sender's max fee and max priority fee per gas.">
                <span className="cluster num">
                  {baseFee !== undefined && <span><span className="muted">Base:</span> {trimNum(formatGwei(baseFee))} Gwei</span>}
                  {tx.maxFeePerGas !== undefined && <span><span className="muted">| Max:</span> {trimNum(formatGwei(tx.maxFeePerGas))} Gwei</span>}
                  {tx.maxPriorityFeePerGas !== undefined && <span><span className="muted">| Max Priority:</span> {trimNum(formatGwei(tx.maxPriorityFeePerGas))} Gwei</span>}
                </span>
              </Row>
            )}
            {baseFee !== undefined && (
              <Row label="Burnt Fees" help="Base fee times gas used.">
                <span className="num">🔥 {trimNum(formatEther(baseFee * receipt.gasUsed))} {nativeSymbol}</span>
              </Row>
            )}
            <Row label="Other Attributes" help="Other data related to this transaction.">
              <span className="cluster">
                <span className="tag">Txn Type: {tx.typeHex ? Number(tx.typeHex) : ''} ({tx.type})</span>
                <span className="tag num">Nonce: {tx.nonce}</span>
                <span className="tag num">Position In Block: {receipt.transactionIndex}</span>
              </span>
            </Row>
            <Row label="Input Data" help="Additional data included for this transaction, commonly the function call.">
              <InputData data={data} explorer={explorer} />
            </Row>
          </>
        )}

        <div className="ov-sep" />
        <Row label="More Details">
          <button className="link-btn" onClick={() => setMore(!more)} aria-expanded={more}>{more ? '− Click to show less' : '+ Click to show more'}</button>
        </Row>
      </section>
    </>
  )
}

function RevertReason({ frames, note, fromTrace }: { frames?: (RevertFrame & { guessed?: boolean })[]; note?: string; fromTrace: boolean }) {
  if (!frames?.length) return <span className="muted">{note ?? 'Reverted with empty data.'}</span>
  const last = frames[frames.length - 1]
  return (
    <div className="revert-box">
      <div>Fail with error <strong className="mono">'{formatFrame(last)}'</strong>{last.guessed && <span className="tag tag-warning" style={{ marginLeft: 8 }}>Guessed</span>}</div>
      {frames.length > 1 && <ol className="frames">{frames.map((f, i) => <li key={i}>{formatFrame(f)}</li>)}</ol>}
      <div className="subtle" style={{ marginTop: 4 }}>{fromTrace ? 'From the call trace.' : 'From replaying the transaction on the state before its block.'}</div>
    </div>
  )
}

type InputMode = 'decoded' | 'default' | 'original'

/** Input data with the explorer's views: decoded, the default (function, MethodID, 32-byte words), and original hex. */
function InputData({ data, explorer }: { data: TxDetails; explorer?: string }) {
  const call = data.decoded?.call
  const [mode, setMode] = useState<InputMode>(call ? 'decoded' : 'default')
  if (data.loaded.kind !== 'mined') return null
  const { tx } = data.loaded
  if (tx.input === '0x') return <span className="muted">0x</span>
  const words = size(tx.input) > 4 ? (tx.input.slice(10).match(/.{1,64}/g) ?? []) : []
  return (
    <div className="stack" style={{ gap: 'var(--space-2)' }}>
      <div className="input-box">
        {mode === 'original' && <div className="mono break">{tx.input}</div>}
        {mode === 'default' && (
          <div className="mono input-default">
            {call && <div>Function: {call.signature}</div>}
            <div>MethodID: {sliceHex(tx.input, 0, 4)}</div>
            {words.map((w, i) => <div key={i} className="break">[{i}]:&nbsp;&nbsp;{w}</div>)}
          </div>
        )}
        {mode === 'decoded' && (call ? (
          <div className="stack" style={{ gap: 'var(--space-2)' }}>
            <div className="cluster"><span className="mono break"><strong>{call.name}</strong> <span className="subtle">{call.signature}</span></span><SourceBadge source={call.source} name={call.abiName} /></div>
            {data.decoded?.routerCommands ? <RouterCommands commands={data.decoded.routerCommands} explorer={explorer} />
              : <DecodedTable call={call} explorer={explorer} />}
          </div>
        ) : (
          <div className="cluster">
            <span className="muted">Not decoded: no ABI and no known signature for {sliceHex(tx.input, 0, 4)}.</span>
            <AddAbiButton address={tx.to} />
          </div>
        ))}
      </div>
      <div className="cluster">
        <span className="subtle">View Input As</span>
        <div className="segmented segmented-sm" role="group" aria-label="Input view">
          {call && <button aria-pressed={mode === 'decoded'} onClick={() => setMode('decoded')}>Decoded</button>}
          <button aria-pressed={mode === 'default'} onClick={() => setMode('default')}>Default View</button>
          <button aria-pressed={mode === 'original'} onClick={() => setMode('original')}>Original</button>
        </div>
        <CopyButton value={tx.input} label="Copy input data" />
        {!call && <AddAbiButton address={tx.to} />}
      </div>
    </div>
  )
}

/** Decoded arguments as the explorer's "# Name Type Data" table. */
function DecodedTable({ call, explorer }: { call: NonNullable<NonNullable<TxDetails['decoded']>['call']>; explorer?: string }) {
  if (call.params.length === 0) return <span className="subtle">No arguments</span>
  const hints = siblingHints(call.params)
  return (
    <div className="table-wrap">
      <table className="decoded-table">
        <thead><tr><th>#</th><th>Name</th><th>Type</th><th>Data</th></tr></thead>
        <tbody>
          {call.params.map((p, i) => (
            <tr key={i}>
              <td className="num">{i}</td>
              <td className="mono">{p.name}</td>
              <td className="mono subtle">{p.type}</td>
              <td><Value value={p.value} type={p.type} components={p.components} explorer={explorer} hint={hints[i]} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const hexByte = (n: number) => `0x${n.toString(16).padStart(2, '0')}`

export function RouterCommands({ commands, explorer, nested = false }: { commands: RouterCommand[]; explorer?: string; nested?: boolean }) {
  return (
    <ol className={`cmd-list ${nested ? 'cmd-nested' : ''}`} start={0}>
      {commands.map((c) => (
        <li key={c.index} className="cmd-item">
          <div className="cluster">
            <strong className="mono">{c.name}</strong>
            <span className="subtle mono">{hexByte(c.command)}</span>
            {c.allowRevert && <span className="tag">allow revert</span>}
          </div>
          {c.error && <div className="field-error">{c.error}</div>}
          {c.actions ? (
            <ol className="cmd-list cmd-nested" start={0}>
              {c.actions.map((a, i) => (
                <li key={i} className="cmd-item">
                  <div className="cluster"><strong className="mono">{a.name}</strong><span className="subtle mono">{hexByte(a.action)}</span></div>
                  {a.error && <div className="field-error">{a.error}</div>}
                  {a.params ? <ParamTable params={a.params} explorer={explorer} /> : <div className="mono break">{a.raw}</div>}
                </li>
              ))}
            </ol>
          ) : c.subPlan ? <RouterCommands commands={c.subPlan} explorer={explorer} nested />
            : c.params ? <ParamTable params={c.params} explorer={explorer} />
            : <div className="mono break">{c.raw}</div>}
        </li>
      ))}
    </ol>
  )
}

function TraceTab({ details, explorer, nativeSymbol }: { details: ReturnType<typeof useTxDetails>; explorer?: string; nativeSymbol: string }) {
  const { trace } = details
  return (
    <section className="card">
      <div className="card-head">
        <p className="muted" style={{ margin: 0 }}>Internal calls of this transaction (call trace)</p>
        {trace.isFetching && <span className="spinner" aria-label="Loading trace" />}
      </div>
      {details.traceUnsupported && !details.traceRequested ? (
        <p className="muted" style={{ margin: 0 }}>Call trace not available on this RPC ({details.traceUnsupported}).</p>
      ) : !details.traceRequested ? (
        <div className="stack" style={{ alignItems: 'flex-start' }}>
          <p className="muted" style={{ margin: 0 }}>Taken from the block explorers when one has it (Blockscout). Otherwise it uses <span className="mono">debug_traceTransaction</span>, which many public RPCs do not offer and which is heavy for the node.</p>
          <button className="btn btn-soft" onClick={details.loadTrace}>Load trace</button>
        </div>
      ) : trace.data?.status === 'ok' ? (
        <CallTrace root={trace.data.root} explorer={explorer} nativeSymbol={nativeSymbol} />
      ) : trace.data?.status === 'unsupported' ? (
        <p className="muted" style={{ margin: 0 }}>Call trace not available on this RPC ({trace.data.reason}).</p>
      ) : trace.data?.status === 'error' || trace.error ? (
        <div className="notice notice-warning">
          The RPC could not trace this transaction: {trace.data?.status === 'error' ? trace.data.message : trace.error?.message.split('\n')[0]}{' '}
          <button className="link-btn" onClick={trace.refetch}>Retry</button>
        </div>
      ) : (
        <div className="muted cluster" role="status"><span className="spinner" aria-hidden /> Tracing</div>
      )}
    </section>
  )
}

function ContractsTab({ chainId, contracts, explorer }: {
  chainId: number
  contracts: Record<Address, ResolvedAbi>
  explorer?: string
}) {
  const entries = Object.entries(contracts) as [Address, ResolvedAbi][]
  return (
    <section className="card">
      <p className="muted" style={{ margin: '0 0 var(--space-3)' }}>
        Contracts this transaction touched and where each ABI came from. Choose an ABI you added, or add a new one, for a contract; it replaces any explorer ABI and is kept in this browser.
      </p>
      {entries.length === 0 ? <p className="muted" style={{ margin: 0 }}>No contracts.</p> : (
        <ul className="tx-list">
          {entries.map(([address, r]) => (
            <li key={address} className="tx-item">
              <div className="cluster" style={{ justifyContent: 'space-between' }}>
                <span className="cluster">
                  <NamedAddress address={address} chainId={chainId} explorer={explorer} />
                </span>
                <SourceBadge source={r.source} name={r.abiName} />
              </div>
              {r.implementation && (
                <div className="cluster subtle">
                  <span>Proxy for</span><NamedAddress address={r.implementation} chainId={chainId} explorer={explorer} short />
                  {r.implementationSource ? <SourceBadge source={r.implementationSource} /> : <span>(no ABI for the implementation)</span>}
                </div>
              )}
              {r.source === 'user' && (
                <div className="subtle">The ABI you chose for this address is used instead of any explorer ABI (including a verified one). Remove the alias to go back to the explorer's.</div>
              )}
              <AbiInput chainId={chainId} address={address} missing={!r.abi} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
