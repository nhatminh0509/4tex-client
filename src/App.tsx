import { useState } from 'react'
import { ConnectModal, WalletBar, useConnectModal } from './components/wallet-bar'
import { PoolPicker, type SelectedPool } from './components/pool-picker'
import { PoolDetails, PoolStrip, usePoolState } from './components/pool-state'
import { SwapForm } from './components/swap-form'
import { SwapHistory } from './components/swap-history'
import { isSwappable } from './pools/swap'

const DEFAULT_CHAIN_ID = 8453

export function App() {
  const [chainId, setChainId] = useState(DEFAULT_CHAIN_ID)
  const [selected, setSelected] = useState<SelectedPool>()
  const [picking, setPicking] = useState(false)
  const [historyVersion, setHistoryVersion] = useState(0)
  const connect = useConnectModal()
  // A pool always belongs to the chain it was loaded on; never show it under another chain.
  const pool = selected?.chainId === chainId ? selected : undefined
  const poolState = usePoolState(chainId, pool)

  const changeChain = (id: number) => {
    setChainId(id)
    setSelected(undefined)
  }
  const selectPool = (p: SelectedPool) => {
    setSelected(p)
    setPicking(false)
  }

  return (
    <>
      <WalletBar chainId={chainId} onChainChange={changeChain} onConnect={connect.show} />
      <main className="page">
        <div className="column">
          {!pool && (
            <div className="intro">
              <h1>Swap on one exact pool</h1>
              <p className="muted">Paste a v4 PoolId or a v2/v3 pool address. Every swap goes straight to that pool through the Universal Router; v4 swaps can carry your own hookData.</p>
            </div>
          )}
          {(!pool || picking) && (
            <PoolPicker chainId={chainId} onSelect={selectPool} onClose={pool ? () => setPicking(false) : undefined} />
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
                  {poolState.error ? 'Could not read the pool state.' : <><span className="spinner" aria-hidden /> Reading pool state</>}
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
        </div>
      </main>
      {connect.open && <ConnectModal chainId={chainId} onClose={connect.hide} />}
    </>
  )
}
