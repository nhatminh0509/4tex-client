import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import type { Address } from 'viem'
import {
  blockscoutNftActivity, readMetadata, readNft, uriStorage, type NftActivity, type NftClient,
} from '../explorer/nft'
import { contractCreator } from '../explorer/contract-creator'
import { readLpPosition } from '../explorer/lp-position'
import { lowerAddress } from '../lib/address-case'
import { addressHref, txHref } from '../lib/hash-route'
import { useT, t } from '../lib/i18n'
import { getV4Chain } from '../v4/chains'
import { ExplorerSearch } from './explorer-search'
import { LpPositionCard } from './lp-position-card'
import { Row, timeAgo } from './tx-view/tx-view'
import { nullName } from './tx-view/transfers-view'
import { AddressText } from './tx-view/value-view'
import { CopyButton, groupDigits, shortHex } from './ui'

// The explorer's NFT page: one token of an ERC-721 or ERC-1155 contract, laid out as a block explorer shows it.
// Everything comes from public sources: the contract over the RPC (standard, owner, metadata URI), the metadata
// itself (on-chain or through a gateway), and Blockscout for the contract's creator and the token's transfers.

const firstLine = (e: unknown) => (e as Error).message.split('\n')[0]
/** An explorer request that failed, said plainly: a timeout reads as "did not answer". */
const scoutError = (e: unknown) => {
  const message = firstLine(e)
  return /timed? ?out|abort/i.test(message) ? t('Blockscout did not answer in time. Try again later.') : t('Blockscout: {error}', { error: message })
}

/** The token's image, or a placeholder when there is none or it does not load. */
function NftImage({ src, alt }: { src?: string; alt: string }) {
  const tr = useT()
  const [failed, setFailed] = useState(false)
  if (!src || failed) return <div className="nft-image nft-image-empty muted">{src ? tr('The image could not be loaded.') : tr('No image')}</div>
  // An <img> never runs scripts, so an SVG from the metadata (on-chain or not) is safe to show this way.
  return <img className="nft-image" src={src} alt={alt} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
}

/** The token's transfers, newest first, from Blockscout. */
function ItemActivity({ items, loading, error, chainId, explorer, showAmount }: {
  items?: NftActivity[]
  loading: boolean
  error?: string
  chainId: number
  explorer?: string
  showAmount: boolean
}) {
  const tr = useT()
  return (
    <section className="card stack" aria-labelledby="nft-activity-title">
      <div className="card-head">
        <h2 className="card-title" id="nft-activity-title">{tr('Item Activity')}</h2>
        {items && <span className="subtle">{items.length === 1 ? tr('A total of 1 record found') : tr('A total of {count} records found', { count: items.length })}</span>}
      </div>
      {loading ? <div className="muted cluster" role="status"><span className="spinner" aria-hidden /> {tr('Reading the transfers')}</div>
        : error ? <div className="notice notice-warning">{tr('The transfers could not be read: {error}', { error })}</div>
        : !items?.length ? <p className="muted" style={{ margin: 0 }}>{tr('No transfer found for this token.')}</p>
        : (
          <div className="table-scroll">
            <table className="nft-activity">
              <thead>
                <tr>
                  <th>{tr('Transaction Hash')}</th><th>{tr('Block')}</th><th>{tr('Age')}</th><th>{tr('Action')}</th>
                  {showAmount && <th>{tr('Quantity')}</th>}
                  <th>{tr('From')}</th><th>{tr('To')}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((a, i) => (
                  <tr key={`${a.txHash}-${i}`}>
                    <td>
                      <span className="cluster" style={{ gap: 2, flexWrap: 'nowrap' }}>
                        <a className="mono" href={txHref(a.txHash, chainId)} title={a.txHash}>{shortHex(a.txHash, 12, 4)}</a>
                        <CopyButton value={a.txHash} label={tr('Copy transaction hash')} />
                      </span>
                    </td>
                    <td className="num">{a.block !== undefined ? (explorer ? <a href={`${explorer}/block/${a.block}`} target="_blank" rel="noreferrer">{a.block.toString()}</a> : a.block.toString()) : '–'}</td>
                    <td className="subtle">{a.timestamp !== undefined ? timeAgo(a.timestamp) : '–'}</td>
                    <td><span className={`tag ${a.action === 'Mint' ? 'tag-accent' : ''}`}>{a.action}</span></td>
                    {showAmount && <td className="num">{a.amount !== undefined ? groupDigits(a.amount.toString()) : '–'}</td>}
                    <td><AddressText address={a.from} explorer={explorer} short name={nullName(a.from)} /></td>
                    <td><AddressText address={a.to} explorer={explorer} short name={nullName(a.to)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </section>
  )
}

function NftBody({ chainId, contract, tokenId }: { chainId: number; contract: Address; tokenId: bigint }) {
  const tr = useT()
  const client = usePublicClient({ chainId })
  const explorer = getV4Chain(chainId).chain.blockExplorers?.default.url

  const info = useQuery({
    queryKey: ['nft', chainId, contract, tokenId.toString()],
    enabled: Boolean(client),
    queryFn: () => readNft(client as unknown as NftClient, contract, tokenId),
  })
  const uri = info.data?.uri
  const metadata = useQuery({
    queryKey: ['nft-metadata', uri],
    enabled: Boolean(uri),
    queryFn: ({ signal }) => readMetadata(uri!, signal),
    staleTime: Infinity,
    retry: 1,
  })
  const creator = useQuery({
    queryKey: ['contract-creator', chainId, contract],
    queryFn: async ({ signal }) => (await contractCreator(chainId, contract, signal)) ?? null,
    staleTime: Infinity,
    retry: false,
  })
  const standard = info.data?.standard
  const activity = useQuery({
    queryKey: ['nft-activity', chainId, contract, tokenId.toString()],
    // Only an explorer's index: scanning the RPC's event logs for the token is too heavy for the node.
    queryFn: async ({ signal }) => {
      const items = await blockscoutNftActivity(chainId, contract, tokenId, signal)
      if (!items) throw new Error('No Blockscout explorer indexes this network.')
      return items
    },
    retry: false,
  })
  // A liquidity position NFT (Uniswap v4, Uniswap v3 or a fork of its position manager) also shows its position.
  const owner = info.data?.owner
  const position = useQuery({
    queryKey: ['lp-position', chainId, contract, tokenId.toString(), owner],
    enabled: Boolean(client && standard === 'ERC-721'),
    queryFn: async () => (await readLpPosition(client!, getV4Chain(chainId), contract, tokenId, owner)) ?? null,
    retry: false,
  })

  const meta = metadata.data
  const title = meta?.name ?? `${info.data?.name ?? tr('Token')} #${tokenId}`
  const tokenIdText = tokenId.toString()

  return (
    <>
      <div className="nft-layout">
        <div className="card nft-image-card">
          {metadata.isPending && uri ? <div className="nft-image nft-image-empty muted"><span className="spinner" aria-hidden /></div>
            : <NftImage src={meta?.image} alt={title} />}
        </div>

        <div className="stack" style={{ minWidth: 0 }}>
          <div className="stack" style={{ gap: 'var(--space-1)' }}>
            <h2 className="nft-title break">{title}</h2>
            <span className="cluster" style={{ gap: 4 }}>
              <AddressText address={contract} explorer={explorer} name={info.data?.name} />
            </span>
          </div>

          {info.isPending && <div className="muted cluster" role="status"><span className="spinner" aria-hidden /> {tr('Reading the token')}</div>}
          {info.error && <div className="notice notice-danger">{tr('Could not read the token: {error}', { error: firstLine(info.error) })}</div>}
          {info.data && !standard && (
            <div className="notice notice-warning">{tr('This contract does not answer as an ERC-721 or ERC-1155 token, so this may not be an NFT.')}</div>
          )}

          <section className="card ov-card" aria-label={tr('Details')}>
            {info.data?.owner && (
              <Row label={tr('Owner')} help={tr('The address that holds this token now.')}>
                <AddressText address={info.data.owner} explorer={explorer} />
              </Row>
            )}
            <Row label={tr('Contract Address')} help={tr("The NFT collection's contract.")}>
              <AddressText address={contract} explorer={explorer} name={info.data?.name} />
            </Row>
            <Row label={tr('Creator')} help={tr('The address that deployed the contract (from Sourcify or Blockscout).')}>
              {creator.isPending ? <span className="spinner" aria-label={tr('Looking up the creator')} />
                : creator.data ? <AddressText address={creator.data.creator} explorer={explorer} />
                : <span className="muted">{creator.error ? scoutError(creator.error) : tr('Unknown')}</span>}
              {creator.data?.tx && (
                <span className="subtle cluster" style={{ gap: 4 }}>
                  {tr('in')} <a className="mono" href={txHref(creator.data.tx, chainId)}>{shortHex(creator.data.tx, 10, 6)}</a> · {creator.data.source}
                </span>
              )}
            </Row>
            <Row label={tr('Classification')} help={tr('Where the token\'s metadata is kept: in the contract itself, on IPFS or Arweave, or on a web server.')}>
              {uri ? uriStorage(uri) : <span className="muted">{info.isPending ? '…' : tr('No metadata URI')}</span>}
            </Row>
            <Row label={tr('Token ID')} help={tr("The token's number within the collection.")}>
              <span className="cluster" style={{ gap: 2 }}>
                <strong className="mono num token-id break">{tokenIdText}</strong>
                <CopyButton value={tokenIdText} label={tr('Copy token ID')} />
              </span>
            </Row>
            <Row label={tr('Token Standard')} help={tr('ERC-721: one owner per token. ERC-1155: a token can have many holders.')}>
              {standard ?? <span className="muted">{info.isPending ? '…' : tr('Unknown')}</span>}
            </Row>
            {uri && !uri.startsWith('data:') && (
              <Row label={tr('Metadata URI')} help={tr("Where the token's name, description and image are read from.")}>
                <span className="cluster" style={{ gap: 2 }}>
                  <a className="mono break" href={uri.startsWith('http') ? uri : undefined} target="_blank" rel="noreferrer">{uri}</a>
                  <CopyButton value={uri} label={tr('Copy metadata URI')} />
                </span>
              </Row>
            )}
          </section>

          {position.isPending && standard === 'ERC-721' && (
            <div className="muted cluster" role="status"><span className="spinner" aria-hidden /> {tr('Checking for a liquidity position')}</div>
          )}
          {position.error && <div className="notice notice-warning">{tr('The liquidity position could not be read: {error}', { error: firstLine(position.error) })}</div>}
          {position.data && <LpPositionCard chainId={chainId} position={position.data} />}

          {metadata.error && <div className="notice notice-warning">{tr('The metadata could not be read: {error}', { error: firstLine(metadata.error) })}</div>}
          {meta?.description && (
            <section className="card stack" aria-labelledby="nft-description-title">
              <h3 className="card-title" id="nft-description-title">{tr('Description')}</h3>
              <p className="nft-description" style={{ margin: 0 }}>{meta.description}</p>
              {meta.externalUrl && /^https?:\/\//.test(meta.externalUrl) && (
                <a href={meta.externalUrl} target="_blank" rel="noreferrer noopener" className="break">{meta.externalUrl}</a>
              )}
            </section>
          )}
          {meta && meta.attributes.length > 0 && (
            <section className="card stack" aria-labelledby="nft-properties-title">
              <h3 className="card-title" id="nft-properties-title">{tr('Properties')}</h3>
              <div className="nft-traits">
                {meta.attributes.map((a, i) => (
                  <div key={`${a.trait}-${i}`} className="nft-trait">
                    <span className="subtle">{a.trait}</span>
                    <strong className="break">{a.value}</strong>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      <ItemActivity
        items={activity.data} loading={activity.isPending} error={activity.error ? scoutError(activity.error) : undefined}
        chainId={chainId} explorer={explorer} showAmount={standard === 'ERC-1155'}
      />
    </>
  )
}

/** The explorer's NFT page: the shared search box, then the token, or a prompt when the link is incomplete. */
export function NftPage({ chainId, contract, tokenId }: { chainId: number; contract?: Address; tokenId?: bigint }) {
  const tr = useT()
  const chain = getV4Chain(chainId).chain
  return (
    <>
      <ExplorerSearch chainId={chainId} />
      <div className="tx-page-head">
        <h1>{tr('NFT')}</h1>
        <span className="tag">{chain.name}</span>
      </div>
      {contract && tokenId !== undefined
        ? <NftBody key={`${chainId}:${contract}:${tokenId}`} chainId={chainId} contract={contract} tokenId={tokenId} />
        : (
          <p className="muted" style={{ margin: 0 }}>
            {tr('Open a token from its Token ID on a transaction page, or use a link like')}{' '}
            <span className="mono">#/nft/&lt;contract&gt;/&lt;tokenId&gt;?chain={chainId}</span>.
            {contract && <> {tr('Contract:')} <a className="mono" href={addressHref(contract, chainId)}>{lowerAddress(contract)}</a></>}
          </p>
        )}
    </>
  )
}
