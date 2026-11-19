import { useQueries, useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { formatUnits, zeroAddress, type Address } from 'viem'
import { buildMoves, netByAddress, parseAssetKey, swapOf, type Move, type NetByAsset } from '../../explorer/money-flow'
import { readLpPosition, type LpPosition } from '../../explorer/lp-position'
import { tokenMoves, type TxDetails } from '../../hooks/use-tx-details'
import type { DecodedFrame } from '../../explorer/trace'
import { formatUsd, useTokenPrice, useTokenPrices } from '../../lib/token-prices'
import { t, useT } from '../../lib/i18n'
import { getV4Chain } from '../../v4/chains'
import { UsdValue, groupDigits } from '../ui'
import { TokenId } from './transfers-view'
import { AddressText } from './value-view'

/** The metadata of a token, matched without regard to the case of the address (summary keys are lowercase). */
const metaOf = (data: TxDetails, token: Address) =>
  Object.entries(data.tokens ?? {}).find(([a]) => a.toLowerCase() === token.toLowerCase())?.[1] ?? {}

/** The query that reads the liquidity position behind an NFT (none for other NFTs). */
const lpQuery = (client: ReturnType<typeof usePublicClient>, chainId: number, token: Address, tokenId: bigint) => ({
  queryKey: ['lp-position', chainId, token, tokenId.toString(), undefined],
  enabled: Boolean(client),
  queryFn: async () => (await readLpPosition(client!, getV4Chain(chainId), token, tokenId)) ?? null,
  retry: false,
  staleTime: 60_000,
})

/** What a position holds plus its unclaimed fees (when known), per token. */
const lpAmounts = (p: LpPosition) => [
  { token: p.token0.address, decimals: p.token0.decimals, value: (p.amount0 ?? 0n) + (p.fees0 ?? 0n) },
  { token: p.token1.address, decimals: p.token1.decimals, value: (p.amount1 ?? 0n) + (p.fees1 ?? 0n) },
]

/** The dollar value of a liquidity position now: what it holds, plus the fees it can collect when known. */
function LpValue({ chainId, position: p }: { chainId: number; position: LpPosition }) {
  const tr = useT()
  const p0 = useTokenPrice(chainId, p.token0.address)
  const p1 = useTokenPrice(chainId, p.token1.address)
  const [a0, a1] = lpAmounts(p)
  const usd = p0 && p1 ? Number(formatUnits(a0.value, a0.decimals)) * p0.usd + Number(formatUnits(a1.value, a1.decimals)) * p1.usd : undefined
  const title = p.fees0 !== undefined
    ? tr('{protocol} position {pair}: what it holds now at the current price, with its unclaimed fees. This is its value today, not at the time of this transaction.', { protocol: p.protocol, pair: `${p.token0.symbol}/${p.token1.symbol}` })
    : tr('{protocol} position {pair}: what it holds now at the current price. This is its value today, not at the time of this transaction.', { protocol: p.protocol, pair: `${p.token0.symbol}/${p.token1.symbol}` })
  return (
    <span className="tag" title={title}>
      LP {p.token0.symbol}/{p.token1.symbol}{p.liquidity === 0n && p.fees0 === undefined ? ` · ${tr('closed')}` : usd !== undefined ? ` ≈ ${tr('{usd} now', { usd: formatUsd(usd) })}` : ''}
    </span>
  )
}

/**
 * An NFT: how many (ERC-1155), its id linking to the NFT page, and its collection. A liquidity position NFT
 * (Uniswap v3/v4 and forks) also shows what the position is worth now; other NFTs have no price to read.
 */
function NftAmount({ chainId, token, tokenId, value, data }: { chainId: number; token: Address; tokenId: bigint; value: bigint; data: TxDetails }) {
  const tr = useT()
  const client = usePublicClient({ chainId })
  const position = useQuery({ ...lpQuery(client, chainId, token, tokenId), enabled: Boolean(client) && value === 1n })
  const meta = metaOf(data, token)
  return (
    <span className="cluster" style={{ display: 'inline-flex', gap: 6, rowGap: 2 }}>
      <span className="tag">NFT</span>
      {value !== 1n && <span className="num">{groupDigits(value.toString())} ×</span>}
      <span>{meta.symbol ?? meta.name ?? tr('NFT')}</span>
      <TokenId chainId={chainId} token={token} id={tokenId} />
      {position.data && <LpValue chainId={chainId} position={position.data} />}
    </span>
  )
}

/** An amount with its asset: decimals and symbol when the token's metadata is known, else the raw value. */
function Amount({ chainId, token, tokenId, value, data, nativeSymbol }: { chainId: number; token?: Address; tokenId?: bigint; value: bigint; data: TxDetails; nativeSymbol: string }) {
  const tr = useT()
  if (token && tokenId !== undefined) return <NftAmount chainId={chainId} token={token} tokenId={tokenId} value={value} data={data} />
  const meta = token ? metaOf(data, token) : { decimals: 18, symbol: nativeSymbol }
  const amount = meta.decimals !== undefined ? formatUnits(value, meta.decimals) : tr('{value} (raw)', { value: value.toString() })
  // The amount and its dollar value are separate pieces, so a narrow column puts the dollar value on the next line.
  return (
    <span className="cluster" style={{ display: 'inline-flex', gap: 6, rowGap: 2 }}>
      <span className="num">{meta.decimals !== undefined ? groupDigits(amount) : amount}</span>
      {meta.decimals !== undefined && <UsdValue chainId={chainId} token={token ?? zeroAddress} amount={amount} paren />}
      <span>{meta.symbol ?? t('token')}</span>
    </span>
  )
}

/** The name of an asset as the summary shows it: 'native' is the chain's own currency; an NFT is its collection and id. */
function assetName(key: string, data: TxDetails, nativeSymbol: string): string {
  const { token, tokenId } = parseAssetKey(key)
  if (!token) return nativeSymbol
  const symbol = metaOf(data, token).symbol ?? token
  return tokenId !== undefined ? `${symbol} #${tokenId}` : symbol
}

/**
 * The dollar total of some assets (each with its amount, positive) at today's prices: ETH and tokens with a known
 * price, and liquidity position NFTs at what they hold now. Other NFTs have no price; `unpriced` says how many
 * assets were left out.
 */
function useUsdTotal(chainId: number, assets: [string, bigint][], data: TxDetails): { usd: number; unpriced: number } {
  const client = usePublicClient({ chainId })
  const all = assets.map(([k, v]) => ({ ...parseAssetKey(k), value: v }))
  const nfts = all.filter((a) => a.tokenId !== undefined && a.value === 1n)
  const positions = useQueries({ queries: nfts.map((a) => lpQuery(client, chainId, a.token!, a.tokenId!)) })
  const lps = positions.map((q) => q.data ?? undefined)
  const fungible = all.filter((a) => a.tokenId === undefined)
  const lpTokens = lps.flatMap((p) => (p ? [p.token0.address, p.token1.address] : []))
  const prices = useTokenPrices(chainId, [...fungible.map((a) => a.token ?? zeroAddress), ...lpTokens])
  const usdOf = (token: Address | undefined, value: bigint, decimals: number | undefined) => {
    const price = prices.get((token ?? zeroAddress).toLowerCase())
    return decimals === undefined || price === undefined ? undefined : Number(formatUnits(value, decimals)) * price
  }
  let usd = 0
  let unpriced = all.length - fungible.length - lps.filter(Boolean).length
  for (const a of fungible) {
    const v = usdOf(a.token, a.value, a.token ? metaOf(data, a.token).decimals : 18)
    if (v === undefined) unpriced++
    else usd += v
  }
  for (const p of lps) {
    if (!p) continue
    const parts = lpAmounts(p).map((x) => usdOf(x.token, x.value, x.decimals))
    if (parts.some((v) => v === undefined)) unpriced++
    else usd += parts.reduce((s2, v) => s2! + v!, 0)!
  }
  return { usd, unpriced }
}

function TotalLine({ label, total, count }: { label: string; total: { usd: number; unpriced: number }; count: number }) {
  const tr = useT()
  if (count === 0) return null
  const priced = count - total.unpriced
  return (
    <div className="net-total">
      <span className="muted">{label}: </span>
      {priced === 0
        ? <span className="muted">{tr('no price')}</span>
        : <strong className="num" title={tr("At today's prices, not at the time of this transaction. A liquidity position NFT counts at what it holds now.")}>≈ {formatUsd(total.usd)}</strong>}
      {priced > 0 && total.unpriced > 0 && (
        <span className="subtle"> ({total.unpriced === 1 ? tr('without 1 asset that has no price') : tr('without {count} assets that have no price', { count: total.unpriced })})</span>
      )}
    </div>
  )
}

/** One address's gains and losses, one line per direction, and its swap when it gave one asset for another. */
function NetRow({ chainId, address, net, sender, data, explorer, nativeSymbol }: {
  chainId: number
  address: Address
  net: NetByAsset
  sender: Address
  data: TxDetails
  explorer?: string
  nativeSymbol: string
}) {
  const tr = useT()
  const spent = [...net].filter(([, v]) => v < 0n)
  const received = [...net].filter(([, v]) => v > 0n)
  const swap = swapOf(net)
  const sentTotal = useUsdTotal(chainId, spent.map(([k, v]) => [k, -v]), data)
  const receivedTotal = useUsdTotal(chainId, received, data)
  const isSender = address.toLowerCase() === sender.toLowerCase()
  return (
    <div className="ov-row">
      <div className="ov-label">
        <AddressText address={address} explorer={explorer} short />
        {isSender && <span className="tag">{tr('Sender')}</span>}
      </div>
      <div className="ov-value">
        {swap && (
          <div style={{ marginBottom: 'var(--space-1)' }}>
            <strong>{tr('Swap:')}</strong> {assetName(swap.spent, data, nativeSymbol)} → {assetName(swap.received, data, nativeSymbol)}
          </div>
        )}
        <div className="net-cols">
          <div className="net-col">
            <div className="net-col-head">{tr('Sent')}</div>
            {spent.length === 0 ? <span className="muted">{tr('nothing')}</span>
              : spent.map(([k, v]) => <div key={k}><Amount chainId={chainId} {...parseAssetKey(k)} value={-v} data={data} nativeSymbol={nativeSymbol} /></div>)}
            <TotalLine label={tr('Total')} total={sentTotal} count={spent.length} />
          </div>
          <div className="net-col">
            <div className="net-col-head">{tr('Received')}</div>
            {received.length === 0 ? <span className="muted">{tr('nothing')}</span>
              : received.map(([k, v]) => <div key={k}><Amount chainId={chainId} {...parseAssetKey(k)} value={v} data={data} nativeSymbol={nativeSymbol} /></div>)}
            <TotalLine label={tr('Total')} total={receivedTotal} count={received.length} />
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * The money flow: where each asset came from and where it ended up, from the same ETH, ERC-20 and NFT movements
 * the Overview lists. The order comes from the logs and the call tree (see money-flow.ts). The sender is the account
 * that signed the transaction, which is often not the account whose funds move (a multisig, a smart account), so
 * every address that gained or lost an asset is shown.
 */
export function MoneyFlow({ chainId, data, traceRoot, sender, explorer, nativeSymbol }: {
  chainId: number
  data: TxDetails
  traceRoot?: DecodedFrame
  sender: Address
  explorer?: string
  nativeSymbol: string
}) {
  const tr = useT()
  const moves: Move[] = buildMoves(traceRoot, tokenMoves(data), data.nfts ?? [])
  const rows = netByAddress(moves, sender)

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h2 className="card-title">{tr('Net flow by address')}</h2>
          <span className="subtle">{tr('What each address gained and lost')}</span>
        </div>
        {!traceRoot && <p className="subtle" style={{ margin: '0 0 var(--space-3)' }}>{tr('ETH movements are missing: the call trace is not loaded. Open the Trace tab to load it.')}</p>}
        {rows.map((r) => (
          <div key={r.address}>
            <NetRow chainId={chainId} address={r.address} net={r.net} sender={sender} data={data} explorer={explorer} nativeSymbol={nativeSymbol} />
            <div className="ov-sep" />
          </div>
        ))}
      </section>

      <section className="card">
        <div className="card-head">
          <h2 className="card-title">{tr('Timeline ({count} movements)', { count: moves.length })}</h2>
          <span className="subtle">{tr('In call order: each ETH move at its call, each token transfer at the call that emitted it')}</span>
        </div>
        {moves.length === 0
          ? <p className="muted" style={{ margin: 0 }}>{tr('No ETH, token or NFT moved in this transaction.')}</p>
          : (
            <ol className="xfer-list xfer-list-steps">
              {moves.map((m, i) => (
                <li key={i} className="xfer">
                  <span className="xfer-part"><span className="xfer-label">{tr('Step')}</span> <span className="num">{i + 1}</span></span>
                  <span className="xfer-part xfer-from"><span className="xfer-label">{tr('From')}</span><AddressText address={m.from} explorer={explorer} short /></span>
                  <span className="xfer-part xfer-to"><span className="xfer-label">{tr('To')}</span><AddressText address={m.to} explorer={explorer} short /></span>
                  <span className="xfer-part xfer-for"><span className="xfer-label">{tr('Amount')}</span><Amount chainId={chainId} token={m.token} tokenId={m.tokenId} value={m.value} data={data} nativeSymbol={nativeSymbol} />{m.kind && <span className="tag">{m.kind === 'wrap' ? tr('Wrap') : tr('Unwrap')}</span>}</span>
                </li>
              ))}
            </ol>
          )}
      </section>
    </>
  )
}
