import { lazy, Suspense, useEffect, useState } from 'react'
import { AddressTagEditor } from './components/address-tag-editor'
import { QuickCalc } from './components/quick-calc'
import { AppHeader } from './components/app-header'
import { ConnectModal, useConnectModal } from './components/wallet-bar'
import { PoolPicker, type SelectedPool } from './components/pool-picker'
import { PoolDetails, PoolStrip, usePoolState } from './components/pool-state'
import { SwapForm } from './components/swap-form'
import { SwapHistory } from './components/swap-history'
import { isSwappable } from './pools/swap'
import { TxView } from './components/tx-view/tx-view'
import { AbiLibrary } from './components/abi-library'
import { AddressBookPage } from './components/address-book-page'
import { RpcPage } from './components/rpc-page'
import { TextCasePage } from './components/text-case-page'
import { EpochPage } from './components/epoch-page'
import { CalculatorPage } from './components/calculator-page'
import { ConvertPage } from './components/convert-page'
import { DecoderPage } from './components/decoder-page'
import { SimulatorPage } from './components/simulator-page'
import { HomePage } from './components/home-page'
import { AddressPage } from './components/address-page'
import { NftPage } from './components/nft-page'
import { navigate, parseRoute, useHashRoute } from './lib/hash-route'
import { useLang, useT } from './lib/i18n'
import { ChainScope } from './lib/chain-scope'
import { installAddressHighlight } from './lib/address-highlight'
import { recordToolUse } from './lib/tool-usage'
import { pageSeo, toolOf, TOOLS } from './tools'
import { applySeo } from './lib/seo'

const DEFAULT_CHAIN_ID = 8453

// WalletKit is large and only the bridge needs it, so the bridge loads when it is first opened.
const BridgePage = lazy(() => import('./components/bridge-page').then((m) => ({ default: m.BridgePage })))

export function App() {
  // A tx, address or swap link carries its chain; start on it so the first read goes to the right network.
  const [chainId, setChainId] = useState(() => {
    const r = parseRoute(window.location.hash)
    return (r.view === 'tx' || r.view === 'address' || r.view === 'nft' || r.view === 'swap') && r.chainId ? r.chainId : DEFAULT_CHAIN_ID
  })
  const [selected, setSelected] = useState<SelectedPool>()
  const [picking, setPicking] = useState(false)
  const [historyVersion, setHistoryVersion] = useState(0)
  const connect = useConnectModal()
  const route = useHashRoute()
  const tr = useT()
  const lang = useLang()
  useEffect(() => { applySeo(pageSeo(route.view)) }, [route.view, lang])
  // Only tools are counted: not the home page, and not the settings pages (ABIs, address book, RPC).
  // A tool with several pages (the explorer) is counted once, under its own view.
  useEffect(() => {
    const tool = toolOf(route.view)
    if (tool && TOOLS.includes(tool)) recordToolUse(tool.view)
  }, [route.view])
  useEffect(() => installAddressHighlight(), [])
  // A tx, address or swap link carries its chain; follow it so it is read on the right network.
  useEffect(() => {
    if ((route.view === 'tx' || route.view === 'address' || route.view === 'nft' || route.view === 'swap') && route.chainId && route.chainId !== chainId) {
      setChainId(route.chainId)
      setSelected(undefined)
    }
  }, [route]) // eslint-disable-line react-hooks/exhaustive-deps
  // A pool always belongs to the chain it was loaded on; never show it under another chain.
  const pool = selected?.chainId === chainId ? selected : undefined
  const poolState = usePoolState(chainId, pool)

  const changeChain = (id: number) => {
    setChainId(id)
    setSelected(undefined)
    if (route.view === 'tx' || route.view === 'address' || route.view === 'nft') navigate({ ...route, chainId: id }, { replace: true })
    if (route.view === 'swap') navigate({ view: 'swap', chainId: id }, { replace: true })
  }
  // The pool is kept in the URL, so the swap page can be reopened or shared on the same pool.
  const selectPool = (p: SelectedPool) => {
    setSelected(p)
    setPicking(false)
    navigate({ view: 'swap', pool: p.id, chainId }, { replace: true })
  }

  return (
    <ChainScope.Provider value={chainId}>
      <AppHeader chainId={chainId} onChainChange={changeChain} onConnect={connect.show} />
      <main className="page">
        <div className={`column ${route.view === 'swap' || route.view === 'bridge' ? '' : 'column-wide'}`}>
          {route.view === 'tx' ? <TxView chainId={chainId} hash={route.hash} tab={route.tab ?? 'overview'} onTabChange={(tab) => navigate({ ...route, tab }, { replace: true })} />
            : route.view === 'address' ? <AddressPage chainId={chainId} address={route.address} onConnect={connect.show} tab={route.tab ?? 'read'} onTabChange={(tab) => navigate({ ...route, tab }, { replace: true })} />
            : route.view === 'nft' ? <NftPage chainId={chainId} contract={route.contract} tokenId={route.tokenId} />
            : route.view === 'decode' ? <DecoderPage chainId={chainId} query={route.query} />
            : route.view === 'simulate' ? <SimulatorPage chainId={chainId} />
            : route.view === 'bridge' ? (
              <Suspense fallback={<div className="card muted cluster" role="status"><span className="spinner" aria-hidden /> {tr('Loading the bridge')}</div>}>
                <BridgePage chainId={chainId} onConnect={connect.show} />
              </Suspense>
            )
            : route.view === 'abis' ? <AbiLibrary chainId={chainId} />
            : route.view === 'addresses' ? <AddressBookPage />
            : route.view === 'rpc' ? <RpcPage chainId={chainId} />
            : route.view === 'text' ? <TextCasePage />
            : route.view === 'epoch' ? <EpochPage routeInput={route.input} />
            : route.view === 'calculator' ? <CalculatorPage />
            : route.view === 'convert' ? <ConvertPage query={route.query} />
            : route.view === 'home' ? <HomePage chainId={chainId} /> : <>
          {!pool && (
            <div className="intro">
              <h1>{tr('Swap on one exact pool')}</h1>
              <p className="muted">{tr('Paste a v4 PoolId or a v2/v3 pool address. Every swap goes straight to that pool through the Universal Router; v4 swaps can carry your own hookData.')}</p>
            </div>
          )}
          {(!pool || picking) && (
            <PoolPicker chainId={chainId} onSelect={selectPool} onClose={pool ? () => setPicking(false) : undefined} initialId={!pool && route.view === 'swap' ? route.pool : undefined} />
          )}
          {pool && !picking && (
            <>
              <PoolStrip pool={pool} state={poolState.data} onChange={() => setPicking(true)} />
              {poolState.data ? (
                <SwapForm
                  chainId={chainId}
                  pool={pool}
                  disabled={!isSwappable(poolState.data)}
                  onSwapped={() => { poolState.refetch(); setHistoryVersion((v) => v + 1) }}
                  onConnect={connect.show}
                />
              ) : (
                <div className="card card-raised muted cluster" role="status">
                  {poolState.error ? tr('Could not read the pool state.') : <><span className="spinner" aria-hidden /> {tr('Reading pool state')}</>}
                </div>
              )}
              <PoolDetails
                pool={pool}
                state={poolState.data}
                error={poolState.error}
                refreshing={poolState.isFetching}
                onRefresh={() => poolState.refetch()}
              />
            </>
          )}
          <SwapHistory chainId={chainId} version={historyVersion} />
          </>}
        </div>
      </main>
      <AddressTagEditor />
      <QuickCalc />
      {connect.open && <ConnectModal chainId={chainId} onClose={connect.hide} />}
    </ChainScope.Provider>
  )
}
