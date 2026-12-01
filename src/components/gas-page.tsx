import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { formatEther, formatGwei } from 'viem'
import { usePublicClient } from 'wagmi'
import { messageOf } from '../lib/abi-encode'
import { FEE_PERCENTILES, feeLevels, GAS_PRESETS, SPEEDS, txCost, type FeeLevels } from '../lib/gas-fees'
import { routeHref, type ToolQuery } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { useToolInput } from '../lib/tool-input'
import { V4_BY_ID } from '../v4/chains'
import { ToolIntro } from './tool-kit'

const DEFAULTS = { gas: '21000' }

/** How often the fees are read again: about one Ethereum block. */
const REFRESH_MS = 12_000

/** Gwei with up to 3 decimals, which is as fine as fees are usually quoted. */
const gweiText = (wei: bigint) => {
  const [whole, frac = ''] = formatGwei(wei).split('.')
  const short = frac.slice(0, 3).replace(/0+$/, '')
  return short ? `${whole}.${short}` : whole
}

/** A tiny bar chart of recent base fees, oldest on the left. */
function BaseFeeBars({ fees }: { fees: readonly bigint[] }) {
  const tr = useT()
  const max = fees.reduce((m, f) => (f > m ? f : m), 0n)
  if (max === 0n) return null
  return (
    <div role="img" aria-label={tr('Base fee of the last {n} blocks', { n: fees.length })} style={{ display: 'flex', alignItems: 'flex-end', gap: 2, height: 56 }}>
      {fees.map((fee, i) => (
        <div
          key={i} title={`${gweiText(fee)} gwei`}
          style={{ flex: 1, minHeight: 2, height: `${Math.max(4, Number((fee * 100n) / max))}%`, background: 'var(--accent)', opacity: i === fees.length - 1 ? 1 : 0.45, borderRadius: 2 }}
        />
      ))}
    </div>
  )
}

/** The fees of the selected network: the base fee, a priority fee for each speed, and what a transaction would cost. */
export function GasPage({ chainId, query }: { chainId: number; query?: ToolQuery }) {
  const tr = useT()
  const uid = useId()
  const client = usePublicClient({ chainId })
  const { fields, set } = useToolInput('gas', query, DEFAULTS)
  const chain = V4_BY_ID.get(chainId)?.chain
  const symbol = chain?.nativeCurrency.symbol ?? 'ETH'

  const fees = useQuery({
    queryKey: ['gas-fees', chainId],
    enabled: Boolean(client),
    refetchInterval: REFRESH_MS,
    queryFn: async (): Promise<{ levels?: FeeLevels; gasPrice?: bigint }> => {
      if (!client) return {}
      try {
        return { levels: feeLevels(await client.getFeeHistory({ blockCount: 20, rewardPercentiles: [...FEE_PERCENTILES] })) }
      } catch {
        // A network without EIP-1559 has no fee history: fall back to its single gas price.
        return { gasPrice: await client.getGasPrice() }
      }
    },
  })

  const gas = /^\d+$/.test(fields.gas.trim()) ? BigInt(fields.gas.trim()) : undefined
  const levels = fees.data?.levels
  const rows = levels
    ? SPEEDS.map((speed, i) => ({ speed, tip: levels.tips[i], total: levels.nextBaseFee + levels.tips[i] }))
    : fees.data?.gasPrice !== undefined ? [{ speed: 'Gas price', tip: undefined, total: fees.data.gasPrice }] : []

  return (
    <>
      <ToolIntro title="Gas tracker">{tr('The fees on {chain} now: the base fee, a priority fee for each speed from the last 20 blocks, and what a transaction would cost. Refreshed every 12 seconds.', { chain: chain?.name ?? tr('this network') })}</ToolIntro>

      <section className="card card-raised stack" aria-label={tr('Fees')} aria-busy={fees.isFetching}>
        {fees.isPending && <span className="subtle">{tr('Reading fees')}</span>}
        {fees.error && (
          <div className="notice notice-danger" role="alert">
            {messageOf(fees.error)} <a href={routeHref({ view: 'rpc' })}>{tr('Check the RPC settings.')}</a>
          </div>
        )}
        {levels && (
          <>
            <div className="row-kv"><span className="muted">{tr('Base fee')}</span><span className="mono">{gweiText(levels.baseFee)} gwei</span></div>
            <div className="row-kv"><span className="muted">{tr('Next block base fee')}</span><span className="mono">{gweiText(levels.nextBaseFee)} gwei</span></div>
            <BaseFeeBars fees={levels.baseFees} />
            <span className="subtle">{tr('Up to block {block}', { block: levels.latestBlock.toString() })}</span>
          </>
        )}
      </section>

      {rows.length > 0 && (
        <section className="card card-raised stack" aria-label={tr('Cost')}>
          <div className="field">
            <label className="field-label" htmlFor={`${uid}-gas`}>{tr('Gas limit')}</label>
            <input id={`${uid}-gas`} className="input mono" inputMode="numeric" value={fields.gas} onChange={(e) => set('gas', e.target.value)} aria-invalid={gas === undefined} />
            <div className="cluster">
              {GAS_PRESETS.map((p) => (
                <button key={p.label} type="button" className="btn btn-ghost btn-sm" aria-pressed={fields.gas === String(p.gas)} onClick={() => set('gas', String(p.gas))}>
                  {tr(p.label)} · {p.gas.toLocaleString()}
                </button>
              ))}
            </div>
          </div>
          {rows.map((row) => (
            <div className="row-kv" key={row.speed}>
              <span className="muted">{tr(row.speed)}{row.tip !== undefined && <span className="subtle"> · {tr('tip {tip} gwei', { tip: gweiText(row.tip) })}</span>}</span>
              <span className="mono" style={{ textAlign: 'right' }}>
                {gweiText(row.total)} gwei
                {gas !== undefined && <span className="subtle"> · {formatEther(txCost(gas, row.total))} {symbol}</span>}
              </span>
            </div>
          ))}
        </section>
      )}
    </>
  )
}
