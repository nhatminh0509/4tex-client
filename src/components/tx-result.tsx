import { formatUnits, type Hex, type TransactionReceipt } from 'viem'
import { formatFrame, type RevertFrame } from '../v4/errors'
import type { PoolSwapEvent } from '../pools/swap'
import type { TokenInfo } from '../v4/tokens'
import type { SwapMode } from '../v4/router'
import type { SelectedPool } from './pool-picker'
import { CopyButton, Icon, shortHex } from './ui'
import { txHref } from '../lib/hash-route'
import { lowerAddress } from '../lib/address-case'
import { useT } from '../lib/i18n'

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
    /** The Swap events of the pools swapped through, in route order. */
    swaps: { pool: SelectedPool; event: PoolSwapEvent }[]
    deltaIn?: bigint
    deltaOut?: bigint
    frames: RevertFrame[]
  }
  | { kind: 'send-failed'; message: string }

const signed = (v: bigint, decimals: number) => `${v > 0n ? '+' : ''}${formatUnits(v, decimals)}`

export function TxResult({ outcome, chainId, explorer }: { outcome: TxOutcome; chainId: number; explorer?: string }) {
  const tr = useT()
  if (outcome.kind === 'send-failed') {
    return (
      <section className="card" aria-live="polite">
        <Head title={tr('Not sent')} tag={<span className="tag tag-danger">{tr('Error')}</span>} />
        <div className="notice notice-danger">{outcome.message.split('\n').slice(0, 3).join('\n')}</div>
      </section>
    )
  }

  if (outcome.kind === 'simulation-failed') {
    return (
      <section className="card" aria-live="polite">
        <Head title={tr('Simulation reverted')} tag={<span className="tag tag-danger">{tr('Not sent')}</span>} />
        <p className="muted" style={{ margin: '0 0 var(--space-2)' }}>{tr('The router call was simulated from your address and would revert. Nothing was sent.')}</p>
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
        title={ok ? tr('Swap confirmed') : tr('Swap reverted')}
        tag={<span className={`tag ${ok ? 'tag-success' : 'tag-danger'}`}>{receipt.status}</span>}
      />
      <div className="stack">
        {ok && (
          <div className="grid-2">
            <Delta label={tr('You paid ({symbol})', { symbol: tokIn.symbol })} value={outcome.deltaIn} decimals={tokIn.decimals} />
            <Delta label={tr('You received ({symbol})', { symbol: tokOut.symbol })} value={outcome.deltaOut} decimals={tokOut.decimals} />
          </div>
        )}
        <div className="rows">
          <div className="row-kv">
            <span>{tr('Transaction')}</span>
            <span className="cluster" style={{ justifyContent: 'flex-end' }}>
              <a className="mono" href={txHref(hash, chainId)} title={tr('View this transaction')}>{shortHex(hash, 10, 8)}</a>
              {explorer && <a className="btn btn-ghost btn-sm" href={`${explorer}/tx/${hash}`} target="_blank" rel="noreferrer" aria-label={tr('Open in explorer')}><Icon.external /></a>}
              <CopyButton value={hash} label={tr('Copy transaction hash')} />
            </span>
          </div>
          <div className="row-kv"><span>{tr('Request')}</span><span>{outcome.mode === 'exactIn' ? tr('Exact input') : tr('Exact output')} {formatUnits(outcome.requested, requestedTok.decimals)} {requestedTok.symbol}</span></div>
          <div className="row-kv"><span>{tr('Block')}</span><span>{receipt.blockNumber.toString()}</span></div>
          <div className="row-kv"><span>{tr('Gas used')}</span><span>{tr('{gas} at {price} gwei', { gas: receipt.gasUsed.toLocaleString('en-US'), price: formatUnits(receipt.effectiveGasPrice, 9) })}</span></div>
        </div>
        {swaps.map(({ pool, event: s }, i) => (
          <div key={i} className="metric">
            <div className="metric-label">
              {new Set(swaps.map((x) => x.pool.id)).size > 1 && <strong>{`${pool.token0.symbol}/${pool.token1.symbol} ${pool.version} · `}</strong>}
              {tr("Swap event (amounts from the swapper's side: negative paid in, positive received)")}
            </div>
            <div className="rows" style={{ marginTop: 'var(--space-2)' }}>
              <div className="row-kv"><span>amount0</span><span>{signed(s.amount0, pool.token0.decimals)} {pool.token0.symbol}</span></div>
              <div className="row-kv"><span>amount1</span><span>{signed(s.amount1, pool.token1.decimals)} {pool.token1.symbol}</span></div>
              {s.tick !== undefined && <div className="row-kv"><span>{tr('Tick after')}</span><span>{s.tick}</span></div>}
              {s.fee !== undefined && <div className="row-kv"><span>{tr('Fee (pips)')}</span><span>{s.fee}</span></div>}
              {s.liquidity !== undefined && <div className="row-kv"><span>{tr('Liquidity')}</span><span>{s.liquidity.toString()}</span></div>}
            </div>
          </div>
        ))}
        {ok && !swaps.length && <div className="notice notice-warning">{tr('No Swap event for this pool in the receipt.')}</div>}
        {!ok && <Frames frames={outcome.frames} fallback={tr('Revert data could not be recovered from the RPC.')} />}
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
  const tr = useT()
  return (
    <div className="metric">
      <div className="metric-label">{label}</div>
      <div className="metric-value">{value === undefined ? tr('n/a') : signed(value, decimals)}</div>
    </div>
  )
}

function Frames({ frames, fallback }: { frames: RevertFrame[]; fallback: string }) {
  const tr = useT()
  if (!frames.length) return <div className="notice notice-danger">{fallback.split('\n')[0]}</div>
  const last = frames[frames.length - 1]
  return (
    <div className="notice notice-danger">
      <strong>{last.name}</strong>{last.target && <> {tr('in')} <span className="mono">{lowerAddress(last.target)}</span></>}
      {frames.length > 1 && (
        <ol className="frames">
          {frames.map((f, i) => <li key={i}>{formatFrame(f)}</li>)}
        </ol>
      )}
    </div>
  )
}
