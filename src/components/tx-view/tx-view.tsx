import { useEffect, useState, type ReactNode } from 'react'
import { formatEther, formatGwei, formatUnits, getAddress, isAddressEqual, size, sliceHex, zeroAddress, type Address, type Hex } from 'viem'
import { getV4Chain } from '../../v4/chains'
import { formatFrame, type RevertFrame } from '../../v4/errors'
import { confirmationsOf } from '../../explorer/load-tx'
import type { RouterCommand } from '../../router/decode-commands'
import type { ResolvedAbi } from '../../explorer/resolve-abi'
import type { DecodedFrame } from '../../explorer/trace'
import { useTxDetails, type TxDetails, type TxDetailsState } from '../../hooks/use-tx-details'
import { CopyButton, Icon, TokenAvatar, UsdValue, groupDigits, shortHex } from '../ui'
import { AbiInput, AddAbiButton, AddAbiProvider } from './abi-input'
import { CallTrace, InternalCalls, internalCalls } from './call-trace'
import { MoneyFlow } from './money-flow'
import { movesEth } from '../../explorer/money-flow'
import { LogsTab, TokenTransfers } from './event-list'
import { AllOrNet, NetTransfers, NftTransfers } from './transfers-view'
import { NestedDecodeProvider } from './nested-context'
import type { Decoded } from '../../explorer/decode'
import { AddressText, ContractNameOr, NamedAddress, ParamTable, SourceBadge, Value } from './value-view'
import { siblingHints } from '../../explorer/nested'
import { lowerAddress } from '../../lib/address-case'
import type { TxTab } from '../../lib/hash-route'
import { clearPageTags } from '../../lib/address-book'
import { t, useT } from '../../lib/i18n'
import { MethodTree, useTxCallTree } from '../method-tree'
import { PageTagsContext } from '../address-tag-editor'


export function TxView({ chainId, hash, tab, onTabChange }: { chainId: number; hash?: Hex; tab: TxTab; onTabChange: (tab: TxTab) => void }) {
  const tr = useT()
  const v4 = getV4Chain(chainId)
  const details = useTxDetails(chainId, hash)

  return (
    <>
      <div className="tx-page-head">
        <h1>{tr('Transaction Details')}</h1>
        <span className="tag">{v4.chain.name}</span>
        {hash && (
          <span className="cluster" style={{ marginLeft: 'auto' }}>
            {details.updatedAt > 0 && (
              <span className="subtle" title={tr('A mined transaction is kept for 5 minutes, then loaded again. Refresh loads it now and asks the ABI and name sources again.')}>
                {tr('Updated {time}', { time: new Date(details.updatedAt).toLocaleTimeString() })}
              </span>
            )}
            <button className="btn btn-sm" onClick={details.refresh} disabled={details.isFetching} aria-label={tr('Refresh transaction')}>
              {details.isFetching ? <span className="spinner" aria-hidden /> : <Icon.refresh />} {tr('Refresh')}
            </button>
          </span>
        )}
      </div>
      {hash ? <TxBody key={`${chainId}:${hash}`} chainId={chainId} hash={hash} details={details} tab={tab} onTabChange={onTabChange} />
        : <div className="card muted">{tr('Paste a transaction hash above to see its details.')}</div>}
    </>
  )
}

/** A simulated call shown as a transaction: the block it ran on top of. */
/** `tenderlyUrl` opens the same call in Tenderly's simulator. */
export type SimulationInfo = { baseBlock?: bigint; tenderlyUrl?: string }

/** The sections of a transaction page. With `simulation`, the data is a simulated call's and the page says so. */
export function TxBody({ chainId, hash, details, tab, onTabChange, simulation }: {
  chainId: number
  hash: Hex
  details: TxDetailsState
  tab: TxTab
  onTabChange: (tab: TxTab) => void
  simulation?: SimulationInfo
}) {
  const tr = useT()
  // Labels chosen "this transaction only" last until this transaction is left, or another one is shown.
  useEffect(() => clearPageTags, [chainId, hash])
  const v4 = getV4Chain(chainId)
  const explorer = v4.chain.blockExplorers?.default.url
  const nativeSymbol = v4.chain.nativeCurrency.symbol
  const { tx, trace } = details

  if (tx.isPending) return <div className="card muted cluster" role="status"><span className="spinner" aria-hidden /> {tr('Reading the transaction and fetching ABIs')}</div>
  if (tx.error) {
    return (
      <div className="notice notice-danger" role="alert">
        {simulation
          ? tr('Could not simulate the call: {error}', { error: tx.error.message.split('\n')[0] })
          : tr('Could not read the transaction from the RPC: {error}', { error: tx.error.message.split('\n')[0] })}{' '}
        <button className="link-btn" onClick={() => tx.refetch()}>{tr('Retry')}</button>
      </div>
    )
  }
  const data = tx.data!
  const { loaded } = data
  if (loaded.kind === 'invalid') return <div className="notice notice-danger">{tr('That is not a transaction hash.')}</div>
  if (loaded.kind === 'not-found') {
    return <div className="notice notice-warning" role="status">{tr('Sorry, we are unable to locate this transaction hash ({hash}) on {chain}. Check the network selector.', { hash: shortHex(hash, 10, 8), chain: v4.chain.name })}</div>
  }
  if (loaded.kind === 'pending') {
    return <div className="notice notice-info cluster" role="status"><span className="spinner" aria-hidden /> {tr('Pending: not mined yet. This page checks again every few seconds.')}</div>
  }

  const logs = data.decoded?.logs ?? []
  const traceRoot = trace.data?.status === 'ok' ? trace.data.root : undefined
  const traceContracts = trace.data?.status === 'ok' ? trace.data.contracts : {}
  const contracts: Record<Address, ResolvedAbi> = { ...(data.decoded?.contracts ?? {}), ...traceContracts }
  const missingAbi = Object.values(contracts).filter((c) => !c.abi).length
  const tabs: { id: TxTab; label: ReactNode }[] = [
    { id: 'overview', label: tr('Overview') },
    { id: 'flow', label: tr('Money flow') },
    { id: 'logs', label: <>{tr('Logs')} ({logs.length})</> },
    { id: 'trace', label: tr('Trace') },
    { id: 'abi', label: <>{tr('Contracts & ABI')}{missingAbi > 0 && <span className="tab-dot" title={tr('{count} without ABI', { count: missingAbi })}>{missingAbi}</span>}</> },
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
      <nav className="tx-tabs" role="tablist" aria-label={tr('Transaction sections')}>
        {tabs.map((item) => (
          <button key={item.id} role="tab" aria-selected={tab === item.id} onClick={() => onTabChange(item.id)}>{item.label}</button>
        ))}
        {tx.isFetching && <span className="spinner" aria-label={tr('Refreshing')} style={{ marginLeft: 'auto' }} />}
      </nav>
      {data.decodeError && <div className="notice notice-warning" role="alert">{tr('Decoding failed: {error}. Check the ABIs you pasted in the Contracts & ABI tab.', { error: data.decodeError })}</div>}
      {tab === 'overview' && <Overview chainId={chainId} data={data} explorer={explorer} nativeSymbol={nativeSymbol} latestBlock={details.latestBlock} traceRevert={traceRoot?.error ? traceRoot.revert : undefined} traceRoot={traceRoot} simulation={simulation} />}
      {tab === 'flow' && <MoneyFlow chainId={chainId} data={data} traceRoot={traceRoot} sender={getAddress(loaded.tx.from)} explorer={explorer} nativeSymbol={nativeSymbol} />}
      {tab === 'logs' && <LogsTab logs={logs} explorer={explorer} />}
      {tab === 'trace' && <TraceTab details={details} explorer={explorer} nativeSymbol={nativeSymbol} simulated={Boolean(simulation)} />}
      {tab === 'abi' && <ContractsTab chainId={chainId} contracts={contracts} explorer={explorer} />}
     </NestedDecodeProvider>
    </AddAbiProvider>
    </PageTagsContext.Provider>
  )
}

/** The error of the first call that failed in the call tree, in call order. */
function firstInnerError(frame: DecodedFrame): string | undefined {
  for (const c of frame.calls) {
    const found = c.error ?? firstInnerError(c)
    if (found) return found
  }
  return undefined
}

/** One labelled line of an explorer overview card. */
export function Row({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  const tr = useT()
  return (
    <div className="ov-row">
      <div className="ov-label">
        {help && <span className="ov-help" title={help} aria-label={help} role="img"><Icon.help /></span>}
        <span>{tr('{label}:', { label })}</span>
      </div>
      <div className="ov-value">{children}</div>
    </div>
  )
}

export function timeAgo(seconds: number): string {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - seconds))
  if (s < 60) return t('{count} secs ago', { count: s })
  if (s < 3600) return t('{count} mins ago', { count: Math.floor(s / 60) })
  if (s < 86400) return t('{hours} hrs {mins} mins ago', { hours: Math.floor(s / 3600), mins: Math.floor((s % 3600) / 60) })
  return t('{days} days {hours} hrs ago', { days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600) })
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
  const tr = useT()
  // A contract with no ABI of its own whose call was matched by selector in your library shows that ABI.
  const matchedByLibrary = !resolved?.source && call?.source === 'library'
  return (
    <span className="cluster">
      <span className="tag" title={tr('Contract')}>{tr('Contract')}</span>
      <NamedAddress address={address} chainId={chainId} explorer={explorer} lookup={Boolean(resolved)} />
      {resolved && (matchedByLibrary
        ? <SourceBadge source="library" name={call?.abiName} />
        : <SourceBadge source={resolved.source} name={resolved.abiName} />)}
      {resolved && <AddAbiButton address={address} decodedBy={call?.source} />}
    </span>
  )
}

/** The transaction's method as a call tree, the same view as the method column of an address's transactions. */
function TxMethod({ chainId, hash, input, to }: { chainId: number; hash: Hex; input: Hex; to?: Address }) {
  const tr = useT()
  const { tree, pending } = useTxCallTree(chainId, hash, input, to)
  const fallback = input.length < 10 ? tr('Transfer') : pending ? '…' : sliceHex(input, 0, 4)
  return <MethodTree tree={tree} fallback={<span className="tag mono">{fallback}</span>} />
}

/** One-line summary of what the sender did, from its own token and native flows (explorer "Transaction Action"). */
function TxAction({ chainId, data, nativeSymbol }: { chainId: number; data: TxDetails; nativeSymbol: string }) {
  const tr = useT()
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
  const sent = transfers.find((x) => isAddressEqual(x.from, user))
  const got = transfers.find((x) => isAddressEqual(x.to, user))
  const paid = sent ? amount(sent.token, sent.value) : tx.value > 0n ? { text: trimNum(formatEther(tx.value)), symbol: nativeSymbol, token: undefined } : undefined
  const recv = got ? amount(got.token, got.value) : undefined

  if (receipt.status === 'success' && paid && recv && paid.token !== recv.token) {
    return (
      <span className="tx-action">
        <span className="tx-action-verb">{tr('Swap')}</span>
        <strong className="num">{paid.text}</strong> {paid.token ? <TokenAvatar chainId={chainId} symbol={paid.symbol} address={paid.token} size={16} /> : null}<span>{paid.symbol}</span>
        <span className="muted">{tr('For')}</span>
        <strong className="num">{recv.text}</strong> <TokenAvatar chainId={chainId} symbol={recv.symbol} address={recv.token} size={16} /><span>{recv.symbol}</span>
        {tx.to && <ContractNameOr address={getAddress(tx.to)} chainId={chainId} prefix={<span className="muted">{tr('via')}</span>} />}
      </span>
    )
  }
  if (!tx.to) return <span className="tx-action"><span className="tx-action-verb">{tr('Create')}</span> {tr('contract')}</span>
  if (tx.input === '0x') return <span className="tx-action"><span className="tx-action-verb">{tr('Transfer')}</span><strong className="num">{trimNum(formatEther(tx.value))}</strong> {nativeSymbol}</span>
  return (
    <span className="tx-action">
      <span className="tx-action-verb">{tr('Call')}</span>
      <strong className="mono">{call?.name ?? sliceHex(tx.input, 0, 4)}</strong>
      <span className="muted">{tr('Method by')}</span><AddressText address={tx.from} short compact />
      <span className="muted">{tr('on')}</span><ContractNameOr address={getAddress(tx.to)} chainId={chainId} fallback={shortHex(lowerAddress(tx.to), 8, 6)} />
    </span>
  )
}

function Overview({ chainId, data, explorer, nativeSymbol, traceRevert, traceRoot, latestBlock, simulation }: {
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
  /** Set for a simulated call: there is no hash and no confirmation, and the fee is an estimate. */
  simulation?: SimulationInfo
}) {
  const tr = useT()
  const [more, setMore] = useState(false)
  if (data.loaded.kind !== 'mined') return null
  const { tx, receipt, block } = data.loaded
  const ok = receipt.status === 'success'
  const fee = receipt.gasUsed * receipt.effectiveGasPrice
  const baseFee = block?.baseFeePerGas ?? undefined
  const confirmations = simulation ? undefined : confirmationsOf(latestBlock, receipt.blockNumber)
  // A simulated call runs in a block of its own on top of the block it was asked for: that block is shown.
  const shownBlock = simulation ? simulation.baseBlock ?? receipt.blockNumber - 1n : receipt.blockNumber
  const ts = block ? Number(block.timestamp) : undefined
  const transfers = data.transfers ?? []
  const contracts = data.decoded?.contracts ?? {}
  const ethTransfers = traceRoot ? internalCalls(traceRoot).filter(movesEth) : []
  const nfts = data.nfts ?? []
  const tokens = data.tokens ?? {}
  const erc721 = nfts.filter((n) => n.standard === 'ERC-721')
  const erc1155 = nfts.filter((n) => n.standard === 'ERC-1155')
  // A call inside a successful transaction can still fail (the caller caught it); an explorer notes the first one.
  const innerError = ok && traceRoot ? firstInnerError(traceRoot) : undefined

  return (
    <>
      {simulation ? (
        <div className="notice notice-info" role="note">
          {tr('Simulated with {method} on top of block {block}. Nothing was sent: there is no transaction hash, and the fee is an estimate at that block\'s base fee.', { method: 'eth_simulateV1', block: shownBlock.toString() })}
          {simulation.tenderlyUrl && <>{' '}<a href={simulation.tenderlyUrl} target="_blank" rel="noreferrer" title={tr('Opens the same call in Tenderly. State overrides and your RPC are not carried over.')}>{tr('Open in Tenderly')} <Icon.external /></a></>}
        </div>
      ) : (
        <p className="subtle" style={{ margin: 0 }}>{tr('Data from {source}.', { source: data.loaded.source === 'RPC' ? tr('the RPC') : data.loaded.source })}</p>
      )}
      <section className="card ov-card">
        {!simulation && (
          <Row label={tr('Transaction Hash')} help={tr('A unique identifier generated whenever a transaction is executed.')}>
            <span className="cluster"><span className="mono break">{tx.hash}</span><CopyButton value={tx.hash} label={tr('Copy transaction hash')} />
              {explorer && <a className="btn btn-ghost btn-sm" href={`${explorer}/tx/${tx.hash}`} target="_blank" rel="noreferrer" aria-label={tr("Open in the chain's explorer")}><Icon.external /></a>}
            </span>
          </Row>
        )}
        <Row label={tr('Method')} help={tr('The function the transaction called, and the calls inside it.')}>
          <TxMethod chainId={chainId} hash={tx.hash} input={tx.input} to={tx.to ?? undefined} />
        </Row>
        <Row label={tr('Status')} help={tr('The status of the transaction.')}>
          <div className="stack" style={{ gap: 'var(--space-2)' }}>
            <span className={`status-pill ${ok ? 'is-ok' : 'is-fail'}`}>{ok ? <Icon.check /> : <Icon.fail />}{ok ? tr('Success') : tr('Fail')}</span>
            {!ok && <RevertReason frames={traceRevert?.length ? traceRevert : data.revert} note={data.revertNote} fromTrace={Boolean(traceRevert?.length)} simulated={Boolean(simulation)} />}
          </div>
        </Row>
        <Row label={simulation ? tr('Simulated On Block') : tr('Block')} help={simulation ? tr('The block the call ran on top of: its state is the state the call saw.') : tr('Number of the block in which the transaction is recorded.')}>
          <span className="cluster">
            {explorer ? <a className="num" href={`${explorer}/block/${shownBlock}`} target="_blank" rel="noreferrer">{shownBlock.toString()}</a> : <span className="num">{shownBlock.toString()}</span>}
            {confirmations !== undefined && <span className="tag num">{tr('{count} Block Confirmations', { count: confirmations.toLocaleString('en-US') })}</span>}
            {simulation && <span className="tag">{tr('Simulated')}</span>}
          </span>
        </Row>
        {!simulation && (
          <Row label={tr('Timestamp')} help={tr('The date and time at which the transaction was produced.')}>
            {ts !== undefined ? <span className="cluster" style={{ gap: 6 }}><Icon.clock /><span>{timeAgo(ts)} ({utc(ts)})</span></span> : <span className="muted">{tr('n/a')}</span>}
          </Row>
        )}

        <div className="ov-sep" />
        <Row label={tr('Transaction Action')} help={tr('Highlighted events of the transaction.')}>
          <TxAction chainId={chainId} data={data} nativeSymbol={nativeSymbol} />
        </Row>

        <div className="ov-sep" />
        <Row label={tr('From')} help={tr('The sending party of the transaction.')}>
          <AddressText address={tx.from} explorer={explorer} />
        </Row>
        <Row label={tx.to ? tr('Interacted With (To)') : tr('To')} help={tr('The receiving party of the transaction (could be a contract address).')}>
          <div className="stack" style={{ gap: 2 }}>
            {tx.to ? <ContractLabel chainId={chainId} address={getAddress(tx.to)} explorer={explorer} resolved={tx.input === '0x' ? undefined : contracts[getAddress(tx.to)]} call={data.decoded?.call} />
              : receipt.contractAddress ? <span className="cluster"><span className="muted">[{tr('Contract')}</span><AddressText address={receipt.contractAddress} explorer={explorer} /><span className="muted">{tr('Created]')}</span></span>
              : <span className="muted">{tr('n/a')}</span>}
            {innerError && (
              <span className="inner-error">⚠ {tr('Although one or more Error Occurred')} <span className="mono">[{innerError}]</span> {tr('Contract Execution Completed')}</span>
            )}
          </div>
        </Row>

        {ethTransfers.length > 0 && (
          <>
            <div className="ov-sep" />
            {/* The ETH transfers the contracts made, placed as an explorer places them; every call is in the Trace tab. */}
            <Row label={tr('Internal Transactions: {count}', { count: ethTransfers.length })} help={tr('ETH transfers made by the contracts during the transaction. Every call is in the Trace tab.')}>
              <AllOrNet
                all={<InternalCalls chainId={chainId} calls={ethTransfers} explorer={explorer} nativeSymbol={nativeSymbol} />}
                net={<NetTransfers chainId={chainId} moves={ethTransfers.filter((c) => !c.error).map((c) => ({ from: c.from, to: c.to, value: c.value }))} tokens={tokens} explorer={explorer} nativeSymbol={nativeSymbol} />}
              />
            </Row>
          </>
        )}

        {transfers.length > 0 && (
          <>
            <div className="ov-sep" />
            <Row label={tr('ERC-20 Tokens Transferred: {count}', { count: transfers.length })} help={tr('List of ERC-20 tokens transferred in the transaction.')}>
              <AllOrNet
                all={<TokenTransfers chainId={chainId} transfers={transfers} tokens={tokens} explorer={explorer} />}
                net={<NetTransfers chainId={chainId} moves={transfers.map((x) => ({ token: x.token, from: x.from, to: x.to, value: x.value }))} tokens={tokens} explorer={explorer} nativeSymbol={nativeSymbol} />}
              />
            </Row>
          </>
        )}

        {erc721.length > 0 && (
          <>
            <div className="ov-sep" />
            <Row label={tr('ERC-721 Tokens Transferred: {count}', { count: erc721.length })} help={tr('List of ERC-721 tokens (NFTs) transferred in the transaction.')}>
              <NftTransfers chainId={chainId} nfts={erc721} tokens={tokens} explorer={explorer} />
            </Row>
          </>
        )}

        {erc1155.length > 0 && (
          <>
            <div className="ov-sep" />
            <Row label={tr('ERC-1155 Tokens Transferred: {count}', { count: erc1155.length })} help={tr('List of ERC-1155 tokens transferred in the transaction.')}>
              <NftTransfers chainId={chainId} nfts={erc1155} tokens={tokens} explorer={explorer} />
            </Row>
          </>
        )}

        <div className="ov-sep" />
        <Row label={tr('Value')} help={tr('The value being transacted in the native currency.')}>
          <span className="cluster" style={{ gap: 6 }}>
            <span className="num">{groupDigits(trimNum(formatEther(tx.value)))} {nativeSymbol}</span>
            {tx.value === 0n ? <span className="muted num">($0.00)</span> : <UsdValue chainId={chainId} token={zeroAddress} amount={formatEther(tx.value)} paren />}
          </span>
        </Row>
        <Row label={simulation ? tr('Estimated Fee') : tr('Transaction Fee')} help={simulation ? tr('Gas used times the base fee of the block the call ran on top of.') : tr('Amount paid to process this transaction in the native currency.')}>
          <span className="cluster" style={{ gap: 6 }}>
            <span className="num">{trimNum(formatEther(fee))} {nativeSymbol}</span>
            <UsdValue chainId={chainId} token={zeroAddress} amount={formatEther(fee)} paren />
          </span>
        </Row>
        <Row label={tr('Gas Price')} help={tr('Cost per unit of gas spent for the transaction.')}>
          <span className="num">{trimNum(formatGwei(receipt.effectiveGasPrice))} Gwei <span className="muted">({trimNum(formatEther(receipt.effectiveGasPrice))} {nativeSymbol})</span></span>
        </Row>

        {more && (
          <>
            <div className="ov-sep" />
            <Row label={tr('Gas Limit & Usage by Txn')} help={tr('Maximum amount of gas allocated for the transaction and the amount eventually used.')}>
              <span className="num">{tx.gas.toLocaleString('en-US')} <span className="muted">|</span> {receipt.gasUsed.toLocaleString('en-US')} ({(Number(receipt.gasUsed * 10_000n / (tx.gas || 1n)) / 100).toFixed(2)}%)</span>
            </Row>
            {(baseFee !== undefined || tx.maxFeePerGas !== undefined) && (
              <Row label={tr('Gas Fees')} help={tr("Base fee per gas, and the sender's max fee and max priority fee per gas.")}>
                <span className="cluster num">
                  {baseFee !== undefined && <span><span className="muted">{tr('Base:')}</span> {trimNum(formatGwei(baseFee))} Gwei</span>}
                  {tx.maxFeePerGas !== undefined && <span><span className="muted">| {tr('Max:')}</span> {trimNum(formatGwei(tx.maxFeePerGas))} Gwei</span>}
                  {tx.maxPriorityFeePerGas !== undefined && <span><span className="muted">| {tr('Max Priority:')}</span> {trimNum(formatGwei(tx.maxPriorityFeePerGas))} Gwei</span>}
                </span>
              </Row>
            )}
            {baseFee !== undefined && (
              <Row label={tr('Burnt Fees')} help={tr('Base fee times gas used.')}>
                <span className="num">🔥 {trimNum(formatEther(baseFee * receipt.gasUsed))} {nativeSymbol}</span>
              </Row>
            )}
            <Row label={tr('Other Attributes')} help={tr('Other data related to this transaction.')}>
              <span className="cluster">
                <span className="tag">{tr('Txn Type:')} {tx.typeHex ? Number(tx.typeHex) : ''} ({tx.type})</span>
                <span className="tag num">{tr('Nonce:')} {tx.nonce}</span>
                <span className="tag num">{tr('Position In Block:')} {receipt.transactionIndex}</span>
              </span>
            </Row>
            <Row label={tr('Input Data')} help={tr('Additional data included for this transaction, commonly the function call.')}>
              <InputData data={data} explorer={explorer} />
            </Row>
          </>
        )}

        <div className="ov-sep" />
        <Row label={tr('More Details')}>
          <button className="link-btn" onClick={() => setMore(!more)} aria-expanded={more}>{more ? `− ${tr('Click to show less')}` : `+ ${tr('Click to show more')}`}</button>
        </Row>
      </section>
    </>
  )
}

function RevertReason({ frames, note, fromTrace, simulated = false }: { frames?: (RevertFrame & { guessed?: boolean })[]; note?: string; fromTrace: boolean; simulated?: boolean }) {
  const tr = useT()
  if (!frames?.length) return <span className="muted">{note ?? tr('Reverted with empty data.')}</span>
  const last = frames[frames.length - 1]
  return (
    <div className="revert-box">
      <div>{tr("Fail with error {error}", { error: `'${formatFrame(last)}'` })}{last.guessed && <span className="tag tag-warning" style={{ marginLeft: 8 }}>{tr('Guessed')}</span>}</div>
      {frames.length > 1 && <ol className="frames">{frames.map((f, i) => <li key={i}>{formatFrame(f)}</li>)}</ol>}
      <div className="subtle" style={{ marginTop: 4 }}>{fromTrace ? tr('From the call trace.') : simulated ? tr('From the simulation.') : tr('From replaying the transaction on the state before its block.')}</div>
    </div>
  )
}

type InputMode = 'decoded' | 'default' | 'original'

/** Input data with the explorer's views: decoded, the default (function, MethodID, 32-byte words), and original hex. */
function InputData({ data, explorer }: { data: TxDetails; explorer?: string }) {
  const tr = useT()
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
            {call && <div>{tr('Function:')} {call.signature}</div>}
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
            <span className="muted">{tr('Not decoded: no ABI and no known signature for {selector}.', { selector: sliceHex(tx.input, 0, 4) })}</span>
            <AddAbiButton address={tx.to} />
          </div>
        ))}
      </div>
      <div className="cluster">
        <span className="subtle">{tr('View Input As')}</span>
        <div className="segmented segmented-sm" role="group" aria-label={tr('Input view')}>
          {call && <button aria-pressed={mode === 'decoded'} onClick={() => setMode('decoded')}>{tr('Decoded')}</button>}
          <button aria-pressed={mode === 'default'} onClick={() => setMode('default')}>{tr('Default View')}</button>
          <button aria-pressed={mode === 'original'} onClick={() => setMode('original')}>{tr('Original')}</button>
        </div>
        <CopyButton value={tx.input} label={tr('Copy input data')} />
        {!call && <AddAbiButton address={tx.to} />}
      </div>
    </div>
  )
}

/** Decoded arguments as the explorer's "# Name Type Data" table. */
function DecodedTable({ call, explorer }: { call: NonNullable<NonNullable<TxDetails['decoded']>['call']>; explorer?: string }) {
  const tr = useT()
  if (call.params.length === 0) return <span className="subtle">{tr('No arguments')}</span>
  const hints = siblingHints(call.params)
  return (
    <div className="table-wrap">
      <table className="decoded-table">
        <thead><tr><th>#</th><th>{tr('Name')}</th><th>{tr('Type')}</th><th>{tr('Data')}</th></tr></thead>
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
  const tr = useT()
  return (
    <ol className={`cmd-list ${nested ? 'cmd-nested' : ''}`} start={0}>
      {commands.map((c) => (
        <li key={c.index} className="cmd-item">
          <div className="cluster">
            <strong className="mono">{c.name}</strong>
            <span className="subtle mono">{hexByte(c.command)}</span>
            {c.allowRevert && <span className="tag">{tr('allow revert')}</span>}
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

function TraceTab({ details, explorer, nativeSymbol, simulated }: { details: TxDetailsState; explorer?: string; nativeSymbol: string; simulated: boolean }) {
  const tr = useT()
  const { trace } = details
  return (
    <section className="card">
      <div className="card-head">
        <p className="muted" style={{ margin: 0 }}>{tr('Internal calls of this transaction (call trace)')}</p>
        {trace.isFetching && <span className="spinner" aria-label={tr('Loading trace')} />}
      </div>
      {details.traceUnsupported && !details.traceRequested ? (
        <p className="muted" style={{ margin: 0 }}>{tr('Call trace not available on this RPC ({reason}).', { reason: details.traceUnsupported })}</p>
      ) : !details.traceRequested ? (
        <div className="stack" style={{ alignItems: 'flex-start' }}>
          <p className="muted" style={{ margin: 0 }}>{simulated
            ? tr('Asks your RPC with {method}, then the public trace RPC built into the app for this network, only when you press the button: many public RPCs do not offer it, and it is heavy for the node.', { method: 'debug_traceCall' })
            : tr('Taken with the page from the block explorers (Blockscout) or a public trace RPC built into the app, when one has it. Otherwise it asks your RPCs (Settings) with {method}, only when you press the button: many public RPCs do not offer it, and it is heavy for the node.', { method: 'debug_traceTransaction' })}</p>
          <button className="btn btn-soft" onClick={details.loadTrace}>{tr('Load trace')}</button>
        </div>
      ) : trace.data?.status === 'ok' ? (
        <div className="stack" style={{ gap: 'var(--space-2)' }}>
          <span className="subtle">{tr('Trace from {source}.', { source: trace.data.source ?? tr('your RPC') })}</span>
          <CallTrace root={trace.data.root} explorer={explorer} nativeSymbol={nativeSymbol} />
        </div>
      ) : trace.data?.status === 'unsupported' ? (
        <p className="muted" style={{ margin: 0 }}>{tr('Call trace not available on this RPC ({reason}).', { reason: trace.data.reason })}</p>
      ) : trace.data?.status === 'error' || trace.error ? (
        <div className="notice notice-warning">
          {tr('The RPC could not trace this transaction: {error}', { error: trace.data?.status === 'error' ? trace.data.message : trace.error?.message.split('\n')[0] })}{' '}
          <button className="link-btn" onClick={trace.refetch}>{tr('Retry')}</button>
        </div>
      ) : (
        <div className="muted cluster" role="status"><span className="spinner" aria-hidden /> {tr('Tracing')}</div>
      )}
    </section>
  )
}

function ContractsTab({ chainId, contracts, explorer }: {
  chainId: number
  contracts: Record<Address, ResolvedAbi>
  explorer?: string
}) {
  const tr = useT()
  const entries = Object.entries(contracts) as [Address, ResolvedAbi][]
  return (
    <section className="card">
      <p className="muted" style={{ margin: '0 0 var(--space-3)' }}>
        {tr('Contracts this transaction touched and where each ABI came from. Choose an ABI you added, or add a new one, for a contract; it replaces any explorer ABI and is kept in this browser.')}
      </p>
      {entries.length === 0 ? <p className="muted" style={{ margin: 0 }}>{tr('No contracts.')}</p> : (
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
                  <span>{tr('Proxy for')}</span><NamedAddress address={r.implementation} chainId={chainId} explorer={explorer} short />
                  {r.implementationSource ? <SourceBadge source={r.implementationSource} /> : <span>{tr('(no ABI for the implementation)')}</span>}
                </div>
              )}
              {r.source === 'user' && (
                <div className="subtle">{tr("The ABI you chose for this address is used instead of any explorer ABI (including a verified one). Remove the alias to go back to the explorer's.")}</div>
              )}
              <AbiInput chainId={chainId} address={address} missing={!r.abi} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
