import { useEffect, useId, useMemo, useState } from 'react'
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { formatEther, size, type Address } from 'viem'
import { resolveAbi } from '../explorer/resolve-abi'
import { codeKind, type CodeKind } from '../explorer/delegation'
import { clearAddressInfo, loadAddressInfo, saveAddressInfo } from '../explorer/address-info-cache'
import { clearAddressTxs } from '../explorer/address-tx-cache'
import { TX_CACHE_MS } from '../explorer/load-tx'
import { contractCreator } from '../explorer/contract-creator'
import { contractFunctions, functionSignature, matchCalldata } from '../explorer/contract-call'
import { argTexts } from '../explorer/abi-args'
import { normalizeHex } from '../explorer/manual-decode'
import { useAbiFingerprint } from '../lib/abi-store'
import { useAddressTag } from '../lib/address-book'
import { AddressTransactions } from './address-transactions'
import { ExplorerStats } from './explorer-stats'
import { addressHref, txHref, type AddressSection, type AddressTab } from '../lib/hash-route'
import { lowerAddress } from '../lib/address-case'
import { useT } from '../lib/i18n'
import { useContractName } from '../hooks/use-contract-name'
import { getV4Chain } from '../v4/chains'
import { AbiInput } from './abi-assign'
import { FunctionList, type Prefill } from './contract-functions'
import { NestedDecodeProvider } from './tx-view/nested-context'
import { AddressText, SourceBadge } from './tx-view/value-view'
import { Icon, shortHex } from './ui'

// The explorer's address page: what an address is (account, contract, proxy, delegated account), its balance and
// nonce, and for a contract its functions to read, write and simulate.

const NO_CONTRACTS = {}

/** The contract an account delegates to (EIP-7702), named the way contracts are named everywhere in the app. */
function DelegateLink({ delegate, chainId }: { delegate: Address; chainId: number }) {
  const { label } = useContractName(delegate, { chainId })
  return (
    <span className="stack" style={{ gap: 0, alignItems: 'flex-end' }}>
      <a href={addressHref(delegate, chainId)}>{label ?? <span className="mono">{lowerAddress(delegate)}</span>}</a>
      {label && <span className="mono subtle">{lowerAddress(delegate)}</span>}
    </span>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="row-kv">
      <span>{label}</span>
      <span>{children}</span>
    </div>
  )
}

/** The queries an address page reads: its own, and the contract creator. */
const isAddressQuery = (q: { queryKey: readonly unknown[] }) =>
  typeof q.queryKey[0] === 'string' && (q.queryKey[0].startsWith('address-') || q.queryKey[0] === 'contract-creator')

/** An address's balance, nonce and what kind of account or contract it is. */
type AddressInfo = { balance: bigint; nonce: number; code: CodeKind }

function AddressBody({ chainId, address, onConnect, tab, onTabChange, section, onSectionChange, onLoaded }: {
  chainId: number; address: Address; onConnect: () => void; tab: AddressTab; onTabChange: (tab: AddressTab) => void
  section: AddressSection; onSectionChange: (section: AddressSection) => void; onLoaded: (at: number) => void
}) {
  const tr = useT()
  const client = usePublicClient({ chainId })
  const chain = getV4Chain(chainId).chain
  const explorer = chain.blockExplorers?.default.url
  const abiVersion = useAbiFingerprint()
  const uid = useId()
  const [calldata, setCalldata] = useState('')
  const [calldataNote, setCalldataNote] = useState<{ error?: string; signature?: string }>()
  const [prefill, setPrefill] = useState<Prefill>()

  // Read once per mount: the info saved by an earlier visit shows at once, and is read again once it is stale.
  const [savedInfo] = useState(() => loadAddressInfo<AddressInfo>(chainId, address))
  const info = useQuery({
    queryKey: ['address-info', chainId, address],
    enabled: Boolean(client),
    queryFn: async (): Promise<AddressInfo> => {
      const [balance, nonce, code] = await Promise.all([
        client!.getBalance({ address }),
        client!.getTransactionCount({ address }),
        client!.getCode({ address }),
      ])
      return { balance, nonce, code: codeKind(code) }
    },
    initialData: savedInfo?.data,
    initialDataUpdatedAt: savedInfo?.savedAt,
    staleTime: TX_CACHE_MS,
  })
  useEffect(() => {
    if (info.data && info.dataUpdatedAt) saveAddressInfo(chainId, address, info.data, info.dataUpdatedAt)
  }, [info.data, info.dataUpdatedAt, chainId, address])
  // The page's data is as old as its info: a saved info is shown with the time it was read.
  useEffect(() => {
    if (info.dataUpdatedAt) onLoaded(info.dataUpdatedAt)
  }, [info.dataUpdatedAt, onLoaded])
  const code = info.data?.code
  const isContract = code?.kind === 'contract'
  const delegate = code?.kind === 'delegated' ? code.delegate : undefined
  // A delegated account runs its delegate's code, so its functions are the delegate's, called on the account.
  const abiAddress = isContract ? address : delegate

  const abi = useQuery({
    queryKey: ['address-abi', chainId, abiAddress, abiVersion],
    enabled: Boolean(client && abiAddress),
    queryFn: ({ signal }) => resolveAbi({ client: client! }, chainId, abiAddress!, { signal }),
  })
  const fns = useMemo(() => contractFunctions(abi.data?.abi), [abi.data?.abi])
  const allFns = useMemo(() => [...fns.read, ...fns.write], [fns])

  // Calldata is matched to the contract's functions as it is typed: the function opens on its tab with its arguments filled in.
  const parseCalldata = (text: string) => {
    setCalldata(text)
    const data = text.trim() ? normalizeHex(text) : undefined
    if (!text.trim()) {
      setCalldataNote(undefined)
      setPrefill(undefined)
      return
    }
    const match = data && size(data) >= 4 ? matchCalldata(allFns, data) : undefined
    if (!match || 'error' in match) {
      setCalldataNote({ error: match?.error ?? tr('Paste hex calldata: a 4-byte selector followed by the arguments.') })
      setPrefill(undefined)
      return
    }
    const isRead = match.fn.stateMutability === 'view' || match.fn.stateMutability === 'pure'
    onTabChange(isRead ? 'read' : 'write')
    setCalldataNote({ signature: functionSignature(match.fn) })
    setPrefill((previous) => ({ fn: match.fn, texts: argTexts(match.fn.inputs, match.args), nonce: (previous?.nonce ?? 0) + 1 }))
  }
  // The same names as everywhere else in the app: a Uniswap contract this app knows, a name an explorer gave, or a
  // token's own name; then what the ABI lookup learned. Your own label from the address book comes on top.
  // An account, delegated or not, has no contract or token name of its own, so it is not looked up.
  const known = useContractName(address, { chainId, lookup: isContract })
  const name = isContract ? known.label ?? abi.data?.name ?? abi.data?.implementationName : undefined
  const tag = useAddressTag(address, chainId)
  // Who deployed the contract, from Sourcify or Blockscout (shared with the NFT page's query).
  const creator = useQuery({
    queryKey: ['contract-creator', chainId, address],
    enabled: isContract,
    queryFn: async ({ signal }) => (await contractCreator(chainId, address, signal)) ?? null,
    staleTime: Infinity,
    retry: false,
  })

  return (
    <>
      <section className="card card-raised stack" aria-label={tr('Overview')}>
        <div className="stack" style={{ gap: 'var(--space-1)', minWidth: 0 }}>
          <span style={{ fontSize: 'var(--text-md)' }}>
            <AddressText address={address} explorer={explorer} name={name} />
          </span>
          {(tag?.label || name) && <span className="mono subtle break">{lowerAddress(address)}</span>}
        </div>
        {info.isPending && <div className="muted cluster" role="status"><span className="spinner" aria-hidden /> {tr('Reading the address')}</div>}
        {info.error && <div className="notice notice-danger">{tr('Could not read the address: {error}', { error: (info.error as Error).message.split('\n')[0] })}</div>}
        {info.data && (
          <div className="rows">
            <Row label={tr('Type')}>
              {info.data.code.kind === 'delegated' ? tr('Account with delegated code (EIP-7702)')
                : info.data.code.kind === 'account' ? tr('Account (no code)')
                : abi.data?.implementation ? tr('Proxy contract')
                : tr('Contract ({size} bytes)', { size: info.data.code.size.toLocaleString('en-US') })}
            </Row>
            {tag?.label && <Row label={tr('Your label')}>{tag.label}</Row>}
            {name && <Row label={tr('Name')}><span title={known.title}>{name}</span></Row>}
            {!isContract && (
              <Row label="EIP-7702">
                {delegate ? (
                  <span className="cluster" style={{ justifyContent: 'flex-end', alignItems: 'flex-start' }}>
                    <span className="tag tag-accent">{tr('Delegated to')}</span>
                    <DelegateLink delegate={delegate} chainId={chainId} />
                  </span>
                ) : <span className="subtle">{tr('Not delegated')}</span>}
              </Row>
            )}
            {isContract && (
              <Row label={tr('Creator')}>
                {creator.isPending ? <span className="spinner" aria-label={tr('Looking up the creator')} />
                  : creator.data ? (
                    <span className="stack" style={{ gap: 0, alignItems: 'flex-end' }}>
                      <AddressText address={creator.data.creator} explorer={explorer} short />
                      {creator.data.tx && (
                        <span className="subtle">
                          {tr('in')} <a className="mono" href={txHref(creator.data.tx, chainId)}>{shortHex(creator.data.tx, 10, 6)}</a> · {creator.data.source}
                        </span>
                      )}
                    </span>
                  )
                  : <span className="subtle">{creator.error ? tr('Not available: the sources did not answer') : tr('Unknown')}</span>}
              </Row>
            )}
            {isContract && abi.data?.implementation && (
              <Row label={tr('Implementation')}>
                <a className="mono" href={addressHref(abi.data.implementation, chainId)}>{lowerAddress(abi.data.implementation)}</a>
              </Row>
            )}
            <Row label={tr('Balance')}><span className="num">{formatEther(info.data.balance)} {chain.nativeCurrency.symbol}</span></Row>
            <Row label={tr('Nonce')}><span className="num">{info.data.nonce.toLocaleString('en-US')}</span></Row>
            {abiAddress && (
              <Row label={delegate ? tr("Delegate's ABI") : 'ABI'}>
                <span className="cluster" style={{ justifyContent: 'flex-end' }}>
                  {abi.isPending ? <span className="spinner" aria-label={tr('Looking for the ABI')} />
                    : abi.data?.abi ? <SourceBadge source={abi.data.source} name={abi.data.abiName} />
                    : <span className="subtle">{tr('none found')}</span>}
                </span>
              </Row>
            )}
          </div>
        )}
        {abiAddress && !abi.isPending && (
          <div className="cluster" style={{ justifyContent: 'flex-end' }}>
            {/* A delegate's ABI is the delegate contract's own, so it is aliased to the delegate. */}
            <AbiInput chainId={chainId} address={abiAddress} missing={!abi.data?.abi} />
          </div>
        )}
      </section>

      {abiAddress && abi.data?.abi && (
        <div className="segmented segmented-sm" role="group" aria-label={tr('Sections')} style={{ alignSelf: 'flex-start' }}>
          <button type="button" aria-pressed={section === 'transactions'} onClick={() => onSectionChange('transactions')}>{tr('Transactions')}</button>
          <button type="button" aria-pressed={section === 'contract'} onClick={() => onSectionChange('contract')}>{tr('Contract')}</button>
        </div>
      )}

      {(!(abiAddress && abi.data?.abi) || section === 'transactions') && (
        <AddressTransactions chainId={chainId} address={address} symbol={chain.nativeCurrency.symbol} />
      )}

      {abiAddress && abi.data?.abi && section === 'contract' && (
        <section className="card stack" aria-label={tr('Contract functions')}>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-calldata`}>{tr('Parse calldata')}</label>
            <input
              id={`${uid}-calldata`} className="input mono" value={calldata} placeholder="0xa9059cbb…" spellCheck={false} autoComplete="off"
              onChange={(e) => parseCalldata(e.target.value)} aria-invalid={Boolean(calldataNote?.error)}
            />
            {calldataNote?.error
              ? <span className="field-error">{calldataNote.error}</span>
              : calldataNote?.signature
                ? <span className="subtle mono break">{tr('Parsed as {signature}; its arguments are filled in below.', { signature: calldataNote.signature })}</span>
                : <span className="subtle">{tr("Paste a transaction's input to open its function with the arguments filled in.")}</span>}
          </div>
          <div className="segmented segmented-sm" role="group" aria-label={tr('Contract functions')} style={{ alignSelf: 'flex-start' }}>
            <button type="button" aria-pressed={tab === 'read'} onClick={() => onTabChange('read')}>{tr('Read')} ({fns.read.length})</button>
            <button type="button" aria-pressed={tab === 'write'} onClick={() => onTabChange('write')}>{tr('Write')} ({fns.write.length})</button>
            <button type="button" aria-pressed={tab === 'simulate'} onClick={() => onTabChange('simulate')}>{tr('Simulate')} ({fns.write.length})</button>
          </div>
          {delegate && (
            <div className="notice notice-info">
              {tr("These are the delegate contract's functions, called on this account: they run on the account's own storage and balance. Most delegates only accept calls from the account itself, so Simulate starts from it, and a write from your wallet works only if the delegate lets your wallet call it.")}
            </div>
          )}
          <p className="subtle" style={{ margin: 0 }}>
            {tab === 'read' && tr('Calls on the latest state. Functions without arguments show their value when opened.')}
            {tab === 'write' && tr('Sends a transaction from your connected wallet, which asks you to approve it.')}
            {tab === 'simulate' && tr('Runs a write as an eth_call from any address, without sending it: shows the result, the gas, or why it would revert.')}
          </p>
          <NestedDecodeProvider chainId={chainId} contracts={NO_CONTRACTS}>
            <FunctionList
              key={tab}
              fns={tab === 'read' ? fns.read : fns.write}
              prefill={prefill}
              onPrefillEdit={(texts) => setPrefill((p) => p && { ...p, texts })}
              mode={tab}
              chainId={chainId}
              address={address}
              explorer={explorer}
              onConnect={onConnect}
              defaultFrom={delegate ? address : undefined}
            />
          </NestedDecodeProvider>
        </section>
      )}
    </>
  )
}

/** The explorer's address page: the shared search box, then the address, or a prompt when none is given. */
export function AddressPage({ chainId, address, onConnect, tab, onTabChange, section, onSectionChange }: {
  chainId: number; address?: Address; onConnect: () => void; tab: AddressTab; onTabChange: (tab: AddressTab) => void
  section: AddressSection; onSectionChange: (section: AddressSection) => void
}) {
  const tr = useT()
  const chain = getV4Chain(chainId).chain
  const queryClient = useQueryClient()
  // Any query this page is still reading: while one runs, Refresh shows it is working.
  const loading = useIsFetching({ predicate: isAddressQuery }) > 0
  // Bumped by Refresh: the body is mounted again, so everything it reads is read from the network.
  const [version, setVersion] = useState(0)
  // When the page's data was read, reported by the body.
  const [loadedAt, setLoadedAt] = useState<number>()
  const refresh = () => {
    if (address) {
      clearAddressTxs(chainId, address)
      clearAddressInfo(chainId, address)
    }
    void queryClient.invalidateQueries({ predicate: isAddressQuery })
    setVersion((v) => v + 1)
  }
  return (
    <>
      <div className="tx-page-head">
        <h1>{address ? tr('Address') : tr('Explorer')}</h1>
        <span className="tag">{chain.name}</span>
        {address && (
          <span className="cluster" style={{ marginLeft: 'auto' }}>
            {loadedAt !== undefined && (
              <span className="subtle">{tr('Data loaded at {time}', { time: new Date(loadedAt).toLocaleTimeString() })}</span>
            )}
            <button className="btn btn-sm" onClick={refresh} disabled={loading} aria-label={tr('Refresh address')}>
              {loading ? <span className="spinner" aria-hidden /> : <Icon.refresh />} {tr('Refresh')}
            </button>
          </span>
        )}
      </div>
      {address
        ? <AddressBody key={`${chainId}:${address}:${version}`} chainId={chainId} address={address} onConnect={onConnect} tab={tab} onTabChange={onTabChange} section={section} onSectionChange={onSectionChange} onLoaded={setLoadedAt} />
        : <ExplorerStats chainId={chainId} />}
    </>
  )
}
