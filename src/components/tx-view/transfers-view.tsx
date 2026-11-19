import { useState, type ReactNode } from 'react'
import { formatUnits, zeroAddress, type Address } from 'viem'
import { builtinName } from '../../explorer/builtin-abis'
import { netByAddress, type Move } from '../../explorer/money-flow'
import type { NftTransfer, TokenMeta } from '../../explorer/transfers'
import { nftHref } from '../../lib/hash-route'
import { t, useT } from '../../lib/i18n'
import { CopyButton, TokenAvatar, UsdValue, groupDigits } from '../ui'
import { AddressText } from './value-view'

/** The name a block explorer gives the zero address, which mints come from and burns go to. */
export const nullName = (address: Address) => (address.toLowerCase() === zeroAddress ? t('Null: 0x000…000') : undefined)

/** A token's metadata, matched without regard to the case of the address. */
export const metaOf = (tokens: Record<Address, TokenMeta>, token: Address): TokenMeta =>
  tokens[token] ?? Object.entries(tokens).find(([a]) => a.toLowerCase() === token.toLowerCase())?.[1] ?? {}

/**
 * A token or NFT collection, shown like any other address (name, copy, explorer link, and the popover to view or
 * label it) after the token's logo. The name follows the usual order: your label from the address book (which
 * `AddressText` puts first), then a contract this app knows, then the token's own name, then its symbol.
 */
export function TokenLabel({ chainId, token, meta, explorer }: { chainId: number; token: Address; meta: TokenMeta; explorer?: string }) {
  return (
    <span className="cluster" style={{ gap: 4, flexWrap: 'nowrap', minWidth: 0 }}>
      <TokenAvatar chainId={chainId} symbol={meta.symbol ?? '?'} address={token} size={16} />
      <AddressText address={token} explorer={explorer} short name={builtinName(chainId, token) ?? meta.name ?? meta.symbol} />
    </span>
  )
}

/** "All Transfers" / "Net Transfers", as a block explorer offers them above a list of transfers. */
export function AllOrNet({ all, net }: { all: ReactNode; net: ReactNode }) {
  const tr = useT()
  const [showNet, setShowNet] = useState(false)
  return (
    <div className="stack" style={{ gap: 'var(--space-2)' }}>
      <div className="segmented segmented-sm" role="group" aria-label={tr('Show transfers')} style={{ alignSelf: 'flex-start' }}>
        <button type="button" aria-pressed={!showNet} onClick={() => setShowNet(false)}>{tr('All Transfers')}</button>
        <button type="button" aria-pressed={showNet} onClick={() => setShowNet(true)}>{tr('Net Transfers')}</button>
      </div>
      {showNet ? net : all}
    </div>
  )
}

/**
 * What each address gained (+) or lost (−) per asset over the listed transfers, one line per address. Addresses
 * whose transfers cancel out are left out. `token` undefined in a move is the native currency.
 */
export function NetTransfers({ chainId, moves, tokens, explorer, nativeSymbol }: {
  chainId: number
  moves: Move[]
  tokens: Record<Address, TokenMeta>
  explorer?: string
  nativeSymbol: string
}) {
  const tr = useT()
  const rows = netByAddress(moves, zeroAddress).filter((r) => r.net.size > 0)
  if (rows.length === 0) return <span className="muted">{tr('Every transfer cancels out.')}</span>
  return (
    <ul className="net-list">
      {rows.map((r) => (
        <li key={r.address} className="net-row">
          <AddressText address={r.address} explorer={explorer} short name={nullName(r.address)} />
          <span className="stack" style={{ gap: 2 }}>
            {[...r.net].map(([asset, delta]) => {
              const token = asset === 'native' ? undefined : (asset as Address)
              const meta = token ? metaOf(tokens, token) : { decimals: 18, symbol: nativeSymbol }
              const abs = delta < 0n ? -delta : delta
              const exact = meta.decimals !== undefined ? formatUnits(abs, meta.decimals) : undefined
              return (
                <span key={asset} className="cluster" style={{ gap: 6 }}>
                  <span className={`num ${delta < 0n ? 'net-out' : 'net-in'}`}>
                    {delta < 0n ? '−' : '+'}{exact !== undefined ? groupDigits(exact) : tr('{value} (raw)', { value: abs.toString() })}
                  </span>
                  {exact !== undefined && <UsdValue chainId={chainId} token={token ?? zeroAddress} amount={exact} paren />}
                  {token ? <TokenLabel chainId={chainId} token={token} meta={meta} explorer={explorer} /> : <span>{nativeSymbol}</span>}
                </span>
              )
            })}
          </span>
        </li>
      ))}
    </ul>
  )
}

/**
 * A token id, in full when short, else its start and end (the full id is in the tooltip); the copy button always
 * copies the full id.
 */
export function TokenId({ chainId, token, id }: { chainId: number; token: Address; id: bigint }) {
  const tr = useT()
  const text = id.toString()
  const shown = text.length > 20 ? `${text.slice(0, 8)}…${text.slice(-6)}` : text
  return (
    <span className="xfer-part">
      <span className="xfer-label">{tr('Token ID')}</span>
      {/* Opens the token's own page: its image, owner, metadata and transfers. */}
      <a className="mono num token-id" href={nftHref(token, id, chainId)} title={`${text}\n${tr("Open this token's page")}`}>{shown}</a>
      <CopyButton value={text} label={tr('Copy token ID')} />
    </span>
  )
}

/** ERC-721 or ERC-1155 transfers as a block explorer lists them: the token, then who sent it to whom. */
export function NftTransfers({ chainId, nfts, tokens, explorer }: {
  chainId: number
  nfts: NftTransfer[]
  tokens: Record<Address, TokenMeta>
  explorer?: string
}) {
  const tr = useT()
  return (
    <ul className="nft-list">
      {nfts.map((x, i) => (
        <li key={`${x.logIndex}-${i}`} className="nft-item">
          <span className="cluster" style={{ gap: 6 }}>
            <span className="tag">{x.standard}</span>
            {x.standard === 'ERC-1155' && <span className="num">{tr('For {amount} of', { amount: groupDigits(x.amount.toString()) })}</span>}
            <TokenId chainId={chainId} token={x.token} id={x.tokenId} />
            <TokenLabel chainId={chainId} token={x.token} meta={metaOf(tokens, x.token)} explorer={explorer} />
          </span>
          <span className="cluster" style={{ gap: 'var(--space-3)' }}>
            <span className="xfer-part"><span className="xfer-label">{tr('From')}</span><AddressText address={x.from} explorer={explorer} short name={nullName(x.from)} /></span>
            <span className="xfer-part"><span className="xfer-label">{tr('To')}</span><AddressText address={x.to} explorer={explorer} short name={nullName(x.to)} /></span>
          </span>
        </li>
      ))}
    </ul>
  )
}
