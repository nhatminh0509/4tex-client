import { getV4Chain } from '../../v4/chains'
import { useSimulationDetails } from '../../hooks/use-simulation-details'
import { routeHref, type TxTab } from '../../lib/hash-route'
import { tenderlySimulationUrl, type SimulationQuery } from '../../lib/simulation-query'
import { useT } from '../../lib/i18n'
import { CopyButton, Icon } from '../ui'
import { TxBody } from './tx-view'

/**
 * A simulated call shown as a transaction page: the call in the link runs again with eth_simulateV1 on top of its
 * block, and the result is shown with the explorer's transaction sections. Nothing is signed or sent.
 */
export function SimulationView({ chainId, sim, tab, onTabChange }: {
  chainId: number
  sim?: SimulationQuery
  tab: TxTab
  onTabChange: (tab: TxTab) => void
}) {
  const tr = useT()
  const v4 = getV4Chain(chainId)
  const details = useSimulationDetails(chainId, sim)
  const data = details.tx.data
  const hash = data?.loaded.kind === 'mined' ? data.loaded.tx.hash : '0x'
  const tenderly = sim && tenderlySimulationUrl(chainId, sim)
  const link = sim ? `${window.location.origin}${window.location.pathname}${routeHref({ view: 'simulation', chainId, sim })}` : ''

  return (
    <>
      <div className="tx-page-head">
        <h1>{tr('Simulated Transaction')}</h1>
        <span className="tag">{v4.chain.name}</span>
        {sim?.rpc && <span className="tag" title={sim.rpc}>{tr('Your RPC')}</span>}
        {sim && (
          <span className="cluster" style={{ marginLeft: 'auto' }}>
            {details.updatedAt > 0 && <span className="subtle">{tr('Simulated {time}', { time: new Date(details.updatedAt).toLocaleTimeString() })}</span>}
            <CopyButton value={link} label={tr('Copy link to this simulation')} />
            {tenderly && <a className="btn btn-sm" href={tenderly} target="_blank" rel="noreferrer" title={tr('Opens the same call in Tenderly. State overrides and your RPC are not carried over.')}>{tr('Open in Tenderly')} <Icon.external /></a>}
            <button className="btn btn-sm" onClick={details.refresh} disabled={details.isFetching} aria-label={tr('Simulate again')}>
              {details.isFetching ? <span className="spinner" aria-hidden /> : <Icon.refresh />} {tr('Refresh')}
            </button>
          </span>
        )}
      </div>
      {sim
        ? <TxBody key={routeHref({ view: 'simulation', chainId, sim })} chainId={chainId} hash={hash} details={details} tab={tab} onTabChange={onTabChange} simulation={{ baseBlock: sim.block, tenderlyUrl: tenderly }} />
        : <div className="card muted">{tr('This link names no call to simulate. Run a call in the Simulator, or in the Simulate tab of a contract, then open it as a transaction.')}</div>}
    </>
  )
}
