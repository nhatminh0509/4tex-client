import { formatUnits } from 'viem'
import { MAX_TICK, MIN_TICK, inRange, priceAtTick, type LpPosition } from '../explorer/lp-position'
import { formatUsd, useTokenPrice } from '../lib/token-prices'
import { routeHref } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { DYNAMIC_FEE_FLAG } from '../v4/pool-key'
import { feePercent, priceFromSqrt } from '../v4/state-view'
import type { TokenInfo } from '../v4/tokens'
import { Row } from './tx-view/tx-view'
import { TokenAvatar, UsdValue, groupDigits } from './ui'

// The liquidity position behind an NFT, as a DeFi dashboard shows it: the pool, the price range and whether the
// price is in it, the liquidity, what it holds now and the fees it can collect, each with its dollar value.

/** A token amount with at most `places` decimals, grouped by thousands. */
function amountText(value: bigint, decimals: number, places = 8): string {
  const [whole, frac = ''] = formatUnits(value, decimals).split('.')
  const cut = frac.slice(0, places).replace(/0+$/, '')
  return groupDigits(cut ? `${whole}.${cut}` : whole)
}

const priceText = (n: number) =>
  !Number.isFinite(n) ? '∞' : n === 0 ? '0' : n.toLocaleString('en-US', { maximumSignificantDigits: 6 })

/** One token amount: logo, amount, symbol and its dollar value. */
function TokenAmount({ chainId, token, value }: { chainId: number; token: TokenInfo; value: bigint }) {
  return (
    <span className="cluster" style={{ gap: 6 }}>
      <TokenAvatar chainId={chainId} symbol={token.symbol} address={token.address} size={16} />
      <span className="num">{amountText(value, token.decimals)}</span>
      <span>{token.symbol}</span>
      <UsdValue chainId={chainId} token={token.address} amount={formatUnits(value, token.decimals)} paren />
    </span>
  )
}

/** Two token amounts and, once both prices are known, their total in dollars. */
function TokenPair({ chainId, token0, token1, amount0, amount1 }: { chainId: number; token0: TokenInfo; token1: TokenInfo; amount0: bigint; amount1: bigint }) {
  const tr = useT()
  const p0 = useTokenPrice(chainId, token0.address)
  const p1 = useTokenPrice(chainId, token1.address)
  const total = p0 && p1
    ? Number(formatUnits(amount0, token0.decimals)) * p0.usd + Number(formatUnits(amount1, token1.decimals)) * p1.usd
    : undefined
  return (
    <div className="stack" style={{ gap: 2 }}>
      <TokenAmount chainId={chainId} token={token0} value={amount0} />
      <TokenAmount chainId={chainId} token={token1} value={amount1} />
      {total !== undefined && <span className="subtle">{tr('Total')} ≈ <strong className="num" style={{ color: 'var(--text)' }}>{formatUsd(total)}</strong></span>}
    </div>
  )
}

export function LpPositionCard({ chainId, position: p }: { chainId: number; position: LpPosition }) {
  const tr = useT()
  const { token0, token1 } = p
  const quote = `${token1.symbol} per ${token0.symbol}`
  const fullRange = p.tickLower <= MIN_TICK + 200 && p.tickUpper >= MAX_TICK - 200
  const minPrice = p.tickLower <= MIN_TICK + 200 ? 0 : priceAtTick(p.tickLower, token0.decimals, token1.decimals)
  const maxPrice = p.tickUpper >= MAX_TICK - 200 ? Infinity : priceAtTick(p.tickUpper, token0.decimals, token1.decimals)
  const current = p.sqrtPriceX96 !== undefined ? priceFromSqrt(p.sqrtPriceX96, token0.decimals, token1.decimals) : undefined
  const fee = p.fee === DYNAMIC_FEE_FLAG ? tr('Dynamic fee') : tr('{fee} fee', { fee: feePercent(p.fee) })
  const poolRef = p.poolId ?? p.pool
  const closed = p.liquidity === 0n

  return (
    <section className="card ov-card" aria-labelledby="lp-title">
      <div className="card-head" style={{ marginTop: 'var(--space-2)' }}>
        <h3 className="card-title" id="lp-title">{tr('Position · {protocol}', { protocol: p.protocol })}</h3>
        {closed ? <span className="tag">{tr('Closed')}</span>
          : p.tick === undefined ? null
          : inRange(p) ? <span className="status-pill is-ok">{tr('In range')}</span>
          : <span className="tag tag-warning">{tr('Out of range')}</span>}
      </div>
      <Row label={tr('Pool')} help={tr('The pool this liquidity is in, and its fee tier.')}>
        <span className="cluster" style={{ gap: 6 }}>
          <strong>{token0.symbol} / {token1.symbol}</strong>
          <span className="tag">{fee}</span>
          {poolRef && <a href={routeHref({ view: 'swap', pools: [poolRef], chainId })}>{tr('Open pool')}</a>}
        </span>
      </Row>
      <Row label={tr('Price range')} help={tr('The prices between which the liquidity earns fees. Outside it, it holds only one of the two tokens.')}>
        <span className="stack" style={{ gap: 2 }}>
          <span>{fullRange ? tr('Full range') : <><span className="num">{priceText(minPrice)}</span> – <span className="num">{priceText(maxPrice)}</span> {quote}</>}</span>
          <span className="subtle num">{tr('Ticks {lower} to {upper}', { lower: p.tickLower, upper: p.tickUpper })}</span>
        </span>
      </Row>
      {current !== undefined && (
        <Row label={tr('Current price')} help={tr("The pool's price now.")}>
          <span className="stack" style={{ gap: 2 }}>
            <span><span className="num">{priceText(current)}</span> {quote}</span>
            {p.tick !== undefined && <span className="subtle num">{tr('Tick {tick}', { tick: p.tick })}</span>}
          </span>
        </Row>
      )}
      <Row label={tr('Liquidity')} help={tr("The position's liquidity (L), as the pool counts it.")}>
        <span className="num">{groupDigits(p.liquidity.toString())}</span>
      </Row>
      <Row label={tr('Holdings')} help={tr('What the liquidity would return if it were removed now, at the current price.')}>
        {p.amount0 !== undefined && p.amount1 !== undefined
          ? <TokenPair chainId={chainId} token0={token0} token1={token1} amount0={p.amount0} amount1={p.amount1} />
          : <span className="muted">{tr("The pool's price could not be read.")}</span>}
      </Row>
      <Row label={tr('Unclaimed fees')} help={tr('Fees the owner can collect now.')}>
        {p.fees0 !== undefined && p.fees1 !== undefined
          ? <TokenPair chainId={chainId} token0={token0} token1={token1} amount0={p.fees0} amount1={p.fees1} />
          : <span className="muted">{tr('Could not be computed (collecting could not be simulated from the owner).')}</span>}
      </Row>
    </section>
  )
}
