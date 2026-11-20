import { useQuery } from '@tanstack/react-query'
import { formatGwei, type Block } from 'viem'
import { usePublicClient } from 'wagmi'
import { useT } from '../lib/i18n'

/** How far back the average block time is measured: a longer span smooths out single slow blocks. */
const BLOCK_TIME_SPAN = 10n
const REFRESH_MS = 15_000

type NetworkStats = { number?: bigint; baseFee?: bigint; gasPrice?: bigint; blockTime?: number }

/** Seconds per block between two blocks, or undefined when the span is empty. */
export function blockTimeOf(head: Block, older: Block): number | undefined {
  const span = head.number !== null && older.number !== null ? head.number - older.number : 0n
  return span > 0n ? Number(head.timestamp - older.timestamp) / Number(span) : undefined
}

/**
 * The chain's latest figures from its public RPC: the head block (also its base fee), the gas price, and the average
 * block time over the last few blocks. Three requests per refresh. A figure that cannot be read is left out, and
 * nothing is shown when none can.
 */
export function ExplorerStats({ chainId }: { chainId: number }) {
  const tr = useT()
  const client = usePublicClient({ chainId })
  const stats = useQuery({
    queryKey: ['explorer-stats', chainId],
    enabled: Boolean(client),
    refetchInterval: REFRESH_MS,
    retry: false,
    queryFn: async (): Promise<NetworkStats> => {
      const [head, gas] = await Promise.allSettled([client!.getBlock({ blockTag: 'latest' }), client!.getGasPrice()])
      const latest = head.status === 'fulfilled' ? head.value : undefined
      const older = latest?.number !== null && latest?.number !== undefined && latest.number > BLOCK_TIME_SPAN
        ? await client!.getBlock({ blockNumber: latest.number - BLOCK_TIME_SPAN }).catch(() => undefined)
        : undefined
      return {
        number: latest?.number ?? undefined,
        baseFee: latest?.baseFeePerGas ?? undefined,
        gasPrice: gas.status === 'fulfilled' ? gas.value : undefined,
        blockTime: latest && older ? blockTimeOf(latest, older) : undefined,
      }
    },
  })

  const s = stats.data
  const figures = [
    s?.number !== undefined && { label: tr('Latest block'), value: s.number.toLocaleString('en-US') },
    s?.gasPrice !== undefined && { label: tr('Gas price'), value: `${formatGwei(s.gasPrice)} gwei` },
    s?.baseFee !== undefined && { label: tr('Base fee'), value: `${formatGwei(s.baseFee)} gwei` },
    s?.blockTime !== undefined && { label: tr('Average block time'), value: `${s.blockTime.toFixed(1)} s` },
  ].filter((f): f is { label: string; value: string } => Boolean(f))

  if (figures.length === 0) return null
  return (
    <section className="explorer-stats" aria-label={tr('Network')}>
      {figures.map((f) => (
        <div className="card explorer-stat" key={f.label}>
          <span className="subtle">{f.label}</span>
          <span className="explorer-stat-value">{f.value}</span>
        </div>
      ))}
    </section>
  )
}
