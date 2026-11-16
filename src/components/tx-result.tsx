import { formatUnits, type Hex, type TransactionReceipt } from 'viem'
import { formatFrame, type RevertFrame } from '../v4/errors'
import type { PoolSwapEvent } from '../pools/swap'
import type { TokenInfo } from '../v4/tokens'
import type { SwapMode } from '../v4/router'
import type { SelectedPool } from './pool-picker'
import { CopyButton, Icon, shortHex } from './ui'
import { txHref } from '../lib/hash-route'
import { lowerAddress } from '../lib/address-case'

export type TxOutcome =
  | { kind: 'simulation-failed'; frames: RevertFrame[]; message: string }
  | {
    kind: 'mined'
    hash: Hex
    receipt: TransactionReceipt
    /** Direction and mode of the swap that was sent, not of the form's current state. */
    zeroForOne: boolean
    mode: SwapMode
    requested: bigint
    /** What the user paid and received (native currency when the router wrapped or unwrapped). */
    tokenIn: TokenInfo
    tokenOut: TokenInfo
    swaps: PoolSwapEvent[]
    deltaIn?: bigint
    deltaOut?: bigint
    frames: RevertFrame[]
  }
  | { kind: 'send-failed'; message: string }

const signed = (v: bigint, decimals: number) => `${v > 0n ? '+' : ''}${formatUnits(v, decimals)}`

export function TxResult({ outcome, pool, chainId, explorer }: { outcome: TxOutcome; pool: SelectedPool; chainId: number; explorer?: string }) {
  if (outcome.kind === 'send-failed') {
    return (
      <section className="card" aria-live="polite">
        <Head title="Not sent" tag={<span className="tag tag-danger">Error</span>} />
        <div className="notice notice-danger">{outcome.message.split('\n').slice(0, 3).join('\n')}</div>
      </section>
    )
  }

  if (outcome.kind === 'simulation-failed') {
    return (
      <section className="card" aria-live="polite">
        <Head title="Simulation reverted" tag={<span className="tag tag-danger">Not sent</span>} />
        <p className="muted" style={{ margin: '0 0 var(--space-2)' }}>The router call was simulated from your address and would revert. Nothing was sent.</p>
        <Frames frames={outcome.frames} fallback={outcome.message} />
      </section>
    )
  }

  const { receipt, hash, swaps } = outcome
  const { tokenIn: tokIn, tokenOut: tokOut } = outcome
  const ok = receipt.status === 'success'
  const requestedTok = outcome.mode === 'exactIn' ? tokIn : tokOut

  return (
    <section className="card" aria-live="polite">
      <Head
        title={ok ? 'Swap confirmed' : 'Swap reverted'}
        tag={<span className={`tag ${ok ? 'tag-success' : 'tag-danger'}`}>{receipt.status}</span>}
      />
      <div className="stack">
        {ok && (
          <div className="grid-2">
            <Delta label={`You paid (${tokIn.symbol})`} value={outcome.deltaIn} decimals={tokIn.decimals} />
            <Delta label={`You received (${tokOut.symbol})`} value={outcome.deltaOut} decimals={tokOut.decimals} />
          </div>
        )}
        <div className="rows">
          <div className="row-kv">
            <span>Transaction</span>
            <span className="cluster" style={{ justifyContent: 'flex-end' }}>
              <a className="mono" href={txHref(hash, chainId)} title="View this transaction">{shortHex(hash, 10, 8)}</a>
              {explorer && <a className="btn btn-ghost btn-sm" href={`${explorer}/tx/${hash}`} target="_blank" rel="noreferrer" aria-label="Open in explorer"><Icon.external /></a>}
              <CopyButton value={hash} label="Copy transaction hash" />
            </span>
          </div>
          <div className="row-kv"><span>Request</span><span>{outcome.mode === 'exactIn' ? 'Exact input' : 'Exact output'} {formatUnits(outcome.requested, requestedTok.decimals)} {requestedTok.symbol}</span></div>
          <div className="row-kv"><span>Block</span><span>{receipt.blockNumber.toString()}</span></div>
          <div className="row-kv"><span>Gas used</span><span>{receipt.gasUsed.toLocaleString('en-US')} at {formatUnits(receipt.effectiveGasPrice, 9)} gwei</span></div>
        </div>
        {swaps.map((s, i) => (
          <div key={i} className="metric">
            <div className="metric-label">Swap event (amounts from the swapper's side: negative paid in, positive received)</div>
            <div className="rows" style={{ marginTop: 'var(--space-2)' }}>
              <div className="row-kv"><span>amount0</span><span>{signed(s.amount0, pool.token0.decimals)} {pool.token0.symbol}</span></div>
              <div className="row-kv"><span>amount1</span><span>{signed(s.amount1, pool.token1.decimals)} {pool.token1.symbol}</span></div>
              {s.tick !== undefined && <div className="row-kv"><span>Tick after</span><span>{s.tick}</span></div>}
              {s.fee !== undefined && <div className="row-kv"><span>Fee (pips)</span><span>{s.fee}</span></div>}
              {s.liquidity !== undefined && <div className="row-kv"><span>Liquidity</span><span>{s.liquidity.toString()}</span></div>}
            </div>
          </div>
        ))}
        {ok && !swaps.length && <div className="notice notice-warning">No Swap event for this pool in the receipt.</div>}
        {!ok && <Frames frames={outcome.frames} fallback="Revert data could not be recovered from the RPC." />}
      </div>
    </section>
  )
}

function Head({ title, tag }: { title: string; tag: React.ReactNode }) {
  return (
    <div className="card-head">
      <h2 className="card-title">{title}</h2>
      {tag}
    </div>
  )
}

function Delta({ label, value, decimals }: { label: string; value?: bigint; decimals: number }) {
  return (
    <div className="metric">
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value === undefined ? 'n/a' : signed(value, decimals)}</div>
    </div>
  )
}

function Frames({ frames, fallback }: { frames: RevertFrame[]; fallback: string }) {
  if (!frames.length) return <div className="notice notice-danger">{fallback.split('\n')[0]}</div>
  const last = frames[frames.length - 1]
  return (
    <div className="notice notice-danger">
      <strong>{last.name}</strong>{last.target && <> in <span className="mono">{lowerAddress(last.target)}</span></>}
      {frames.length > 1 && (
        <ol className="frames">
          {frames.map((f, i) => <li key={i}>{formatFrame(f)}</li>)}
        </ol>
      )}
    </div>
  )
}
