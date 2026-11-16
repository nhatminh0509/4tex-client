import { formatUnits, type Address } from 'viem'
import { buildMoves, netByAddress, swapOf, type Move, type NetByAsset } from '../../explorer/money-flow'
import type { TxDetails } from '../../hooks/use-tx-details'
import type { DecodedFrame } from '../../explorer/trace'
import { AddressText } from './value-view'

/** The metadata of a token, matched without regard to the case of the address (summary keys are lowercase). */
const metaOf = (data: TxDetails, token: Address) =>
  Object.entries(data.tokens ?? {}).find(([a]) => a.toLowerCase() === token.toLowerCase())?.[1] ?? {}

/** An amount with its asset: decimals and symbol when the token's metadata is known, else the raw value. */
function Amount({ token, value, data, nativeSymbol }: { token?: Address; value: bigint; data: TxDetails; nativeSymbol: string }) {
  if (!token) return <span><span className="num">{formatUnits(value, 18)}</span> {nativeSymbol}</span>
  const meta = metaOf(data, token)
  const amount = meta.decimals !== undefined ? formatUnits(value, meta.decimals) : `${value} (raw)`
  return <span><span className="num">{amount}</span> {meta.symbol ?? 'token'}</span>
}

/** The name of an asset as the summary shows it: 'native' is the chain's own currency. */
const assetName = (key: string, data: TxDetails, nativeSymbol: string) =>
  key === 'native' ? nativeSymbol : (metaOf(data, key as Address).symbol ?? key)

/** One address's gains and losses, one line per direction, and its swap when it gave one asset for another. */
function NetRow({ address, net, sender, data, explorer, nativeSymbol }: {
  address: Address
  net: NetByAsset
  sender: Address
  data: TxDetails
  explorer?: string
  nativeSymbol: string
}) {
  const spent = [...net].filter(([, v]) => v < 0n)
  const received = [...net].filter(([, v]) => v > 0n)
  const swap = swapOf(net)
  const asset = (key: string) => (key === 'native' ? undefined : (key as Address))
  const isSender = address.toLowerCase() === sender.toLowerCase()
  return (
    <div className="ov-row">
      <div className="ov-label">
        <AddressText address={address} explorer={explorer} short />
        {isSender && <span className="tag">Sender</span>}
      </div>
      <div className="ov-value">
        {swap && (
          <div style={{ marginBottom: 'var(--space-1)' }}>
            <strong>Swap:</strong> {assetName(swap.spent, data, nativeSymbol)} → {assetName(swap.received, data, nativeSymbol)}
          </div>
        )}
        <div>
          <span className="muted">Sent: </span>
          {spent.length === 0 ? <span className="muted">nothing</span>
            : spent.map(([k, v]) => <div key={k}><Amount token={asset(k)} value={-v} data={data} nativeSymbol={nativeSymbol} /></div>)}
        </div>
        <div>
          <span className="muted">Received: </span>
          {received.length === 0 ? <span className="muted">nothing</span>
            : received.map(([k, v]) => <div key={k}><Amount token={asset(k)} value={v} data={data} nativeSymbol={nativeSymbol} /></div>)}
        </div>
      </div>
    </div>
  )
}

/**
 * The money flow: where each asset came from and where it ended up, from the same ETH and ERC-20 movements the
 * Overview lists. The order comes from the logs and the call tree (see money-flow.ts). The sender is the account
 * that signed the transaction, which is often not the account whose funds move (a multisig, a smart account), so
 * every address that gained or lost an asset is shown.
 */
export function MoneyFlow({ data, traceRoot, sender, explorer, nativeSymbol }: {
  data: TxDetails
  traceRoot?: DecodedFrame
  sender: Address
  explorer?: string
  nativeSymbol: string
}) {
  const moves: Move[] = buildMoves(traceRoot, data.transfers ?? [])
  const rows = netByAddress(moves, sender)

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2 className="card-title">Net flow by address</h2>
          <span className="subtle">What each address gained and lost</span>
        </div>
        {!traceRoot && <p className="subtle" style={{ margin: '0 0 var(--space-3)' }}>ETH movements are missing: the call trace is not loaded. Open the Trace tab to load it.</p>}
        {rows.map((r) => (
          <div key={r.address}>
            <NetRow address={r.address} net={r.net} sender={sender} data={data} explorer={explorer} nativeSymbol={nativeSymbol} />
            <div className="ov-sep" />
          </div>
        ))}
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">Timeline ({moves.length} movements)</h2>
          <span className="subtle">In call order: each ETH move at its call, each token transfer at the call that emitted it</span>
        </div>
        {moves.length === 0
          ? <p className="muted" style={{ margin: 0 }}>No ETH or token moved in this transaction.</p>
          : (
            <ol className="xfer-list">
              {moves.map((m, i) => (
                <li key={i} className="xfer">
                  <span className="xfer-part"><span className="xfer-label">Step</span> <span className="num">{i + 1}</span></span>
                  <span className="xfer-part xfer-from"><span className="xfer-label">From</span><AddressText address={m.from} explorer={explorer} short /></span>
                  <span className="xfer-part xfer-to"><span className="xfer-label">To</span><AddressText address={m.to} explorer={explorer} short /></span>
                  <span className="xfer-part xfer-for"><span className="xfer-label">Amount</span><Amount token={m.token} value={m.value} data={data} nativeSymbol={nativeSymbol} /></span>
                </li>
              ))}
            </ol>
          )}
      </section>
    </>
  )
}
