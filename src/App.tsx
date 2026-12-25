import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { AddressTagEditor } from './components/address-tag-editor'
import { QuickCalc } from './components/quick-calc'
import { AppHeader } from './components/app-header'
import { ConnectModal, useConnectModal } from './components/wallet-bar'
import { TxView } from './components/tx-view/tx-view'
import { AbiLibrary } from './components/abi-library'
import { AddressBookPage } from './components/address-book-page'
import { RpcPage } from './components/rpc-page'
import { TextCasePage } from './components/text-case-page'
import { TextComparePage } from './components/text-compare-page'
import { SignaturesPage } from './components/signatures-page'
import { EpochPage } from './components/epoch-page'
import { PoolAddressPage } from './components/pool-address-page'
import { HashPage } from './components/hash-page'
import { AbiEncodePage } from './components/abi-encode-page'
import { HexPage } from './components/hex-page'
import { RawTxPage } from './components/raw-tx-page'
import { CreateAddressPage } from './components/create-address-page'
import { StorageSlotPage } from './components/storage-slot-page'
import { MerklePage } from './components/merkle-page'
import { EnsPage } from './components/ens-page'
import { GasPage } from './components/gas-page'
import { ChainSyncPage } from './components/chain-sync-page'
import { SimulationView } from './components/tx-view/simulation-view'
import { CalculatorPage } from './components/calculator-page'
import { ConvertPage } from './components/convert-page'
import { DecoderPage } from './components/decoder-page'
import { SimulatorPage } from './components/simulator-page'
import { HomePage } from './components/home-page'
import { AddressPage } from './components/address-page'
import { ExplorerSearch } from './components/explorer-search'
import { lowerAddress } from './lib/address-case'
import { NftPage } from './components/nft-page'
import { SwapPage } from './components/swap-page'
import { SmartSwapPage } from './components/smart-swap-page'
import { isInputToolRoute, navigate, parseRoute, useHashRoute, type InputToolRoute, type InputToolView, type ToolQuery } from './lib/hash-route'
import { useLang, useT } from './lib/i18n'
import { ChainScope } from './lib/chain-scope'
import { installAddressHighlight } from './lib/address-highlight'
import { recordToolUse } from './lib/tool-usage'
import { pageSeo, toolOf, TOOLS } from './tools'
import { applySeo } from './lib/seo'

/** The page of each utility tool whose input is kept in the URL. */
const INPUT_TOOL_PAGES: Record<InputToolView, ComponentType<{ chainId: number; query?: ToolQuery }>> = {
  hash: HashPage, 'abi-encode': AbiEncodePage, hex: HexPage, 'raw-tx': RawTxPage,
  'create-address': CreateAddressPage, 'storage-slot': StorageSlotPage, merkle: MerklePage,
  ens: EnsPage, gas: GasPage,
}

function InputToolPage({ route, chainId }: { route: InputToolRoute; chainId: number }) {
  const Page = INPUT_TOOL_PAGES[route.view]
  return <Page chainId={chainId} query={route.query} />
}

const DEFAULT_CHAIN_ID = 8453

// WalletKit is large and only the bridge needs it, so the bridge loads when it is first opened.
const BridgePage = lazy(() => import('./components/bridge-page').then((m) => ({ default: m.BridgePage })))

export function App() {
  // A tx, address or swap link carries its chain; start on it so the first read goes to the right network.
  const [chainId, setChainId] = useState(() => {
    const r = parseRoute(window.location.hash)
    return (r.view === 'tx' || r.view === 'address' || r.view === 'nft' || r.view === 'swap' || r.view === 'smart-swap' || r.view === 'simulation') && r.chainId ? r.chainId : DEFAULT_CHAIN_ID
  })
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
  // Links from before the explorer route (#/tx/… and #/address/…) are moved to #/explorer/… in place.
  useEffect(() => {
    if ((route.view === 'tx' || route.view === 'address') && !window.location.hash.startsWith('#/explorer')) navigate(route, { replace: true })
  }, [route])
  // A tx, address or swap link carries its chain; follow it so it is read on the right network.
  useEffect(() => {
    if ((route.view === 'tx' || route.view === 'address' || route.view === 'nft' || route.view === 'swap' || route.view === 'smart-swap' || route.view === 'simulation') && route.chainId && route.chainId !== chainId) {
      setChainId(route.chainId)
    }
  }, [route]) // eslint-disable-line react-hooks/exhaustive-deps
  const changeChain = (id: number) => {
    setChainId(id)
    if (route.view === 'tx' || route.view === 'address' || route.view === 'nft' || route.view === 'simulation') navigate({ ...route, chainId: id }, { replace: true })
    if (route.view === 'swap') navigate({ view: 'swap', chainId: id }, { replace: true })
    // Tokens belong to the network they were picked on.
    if (route.view === 'smart-swap') navigate({ view: 'smart-swap', chainId: id }, { replace: true })
  }
  return (
    <ChainScope.Provider value={chainId}>
      <AppHeader chainId={chainId} onChainChange={changeChain} onConnect={connect.show} />
      <main className="page">
        <div className={`column ${route.view === 'swap' || route.view === 'smart-swap' || (route.view === 'bridge' && route.tab !== 'iframe') ? '' : 'column-wide'}`}>
          {/* One search box for the explorer: a hash or an address opens its page below it. */}
          {(route.view === 'tx' || route.view === 'address') && (
            <ExplorerSearch chainId={chainId} initial={route.view === 'tx' ? route.hash : route.address ? lowerAddress(route.address) : undefined} />
          )}
          {route.view === 'tx' ? <TxView chainId={chainId} hash={route.hash} tab={route.tab ?? 'overview'} onTabChange={(tab) => navigate({ ...route, tab }, { replace: true })} />
            : route.view === 'address' ? <AddressPage chainId={chainId} address={route.address} onConnect={connect.show} tab={route.tab ?? 'read'} onTabChange={(tab) => navigate({ ...route, tab }, { replace: true })} section={route.section ?? 'transactions'} onSectionChange={(section) => navigate({ ...route, section }, { replace: true })} />
            : route.view === 'nft' ? <NftPage chainId={chainId} contract={route.contract} tokenId={route.tokenId} />
            : route.view === 'decode' ? <DecoderPage chainId={chainId} query={route.query} />
            : route.view === 'simulate' ? <SimulatorPage chainId={chainId} />
            : route.view === 'simulation' ? <SimulationView chainId={chainId} sim={route.sim} tab={route.tab ?? 'overview'} onTabChange={(tab) => navigate({ ...route, tab }, { replace: true })} />
            : route.view === 'sign' ? <SignaturesPage chainId={chainId} onConnect={connect.show} tab={route.tab ?? 'message'} query={route.query} onTabChange={(tab) => navigate({ view: 'sign', tab }, { replace: true })} />
            : route.view === 'bridge' ? (
              <Suspense fallback={<div className="card muted cluster" role="status"><span className="spinner" aria-hidden /> {tr('Loading the bridge')}</div>}>
                <BridgePage chainId={chainId} onConnect={connect.show} tab={route.tab ?? 'walletconnect'} onTabChange={(tab) => navigate({ view: 'bridge', tab }, { replace: true })} />
              </Suspense>
            )
            : route.view === 'abis' ? <AbiLibrary chainId={chainId} />
            : route.view === 'addresses' ? <AddressBookPage />
            : route.view === 'rpc' ? <RpcPage chainId={chainId} />
            : route.view === 'text' ? <TextCasePage />
            : route.view === 'compare' ? <TextComparePage />
            : route.view === 'epoch' ? <EpochPage routeInput={route.input} />
            : route.view === 'pool-address' ? <PoolAddressPage chainId={chainId} />
            : route.view === 'chain-sync' ? <ChainSyncPage />
            : route.view === 'calculator' ? <CalculatorPage />
            : route.view === 'convert' ? <ConvertPage query={route.query} />
            : isInputToolRoute(route) ? <InputToolPage route={route} chainId={chainId} />
            : route.view === 'smart-swap' ? <SmartSwapPage key={chainId} chainId={chainId} tokenIn={route.tokenIn} tokenOut={route.tokenOut} onConnect={connect.show} />
            : route.view === 'home' ? <HomePage chainId={chainId} />
            : <SwapPage key={chainId} chainId={chainId} initialPools={route.pools} onConnect={connect.show} />}
        </div>
      </main>
      <AddressTagEditor />
      <QuickCalc />
      {connect.open && <ConnectModal chainId={chainId} onClose={connect.hide} />}
    </ChainScope.Provider>
  )
}
