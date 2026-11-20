import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { Address, Hex } from 'viem'
import { usePublicClient } from 'wagmi'
import { libraryAbi } from '../explorer/abi-library'
import { buildCallTrees, type CallNode } from '../explorer/call-tree'
import { resolveAbi } from '../explorer/resolve-abi'
import { lookupSignatures } from '../explorer/signatures'
import { TX_CACHE_MS } from '../explorer/load-tx'
import { useAbiFingerprint } from '../lib/abi-store'
import { useT } from '../lib/i18n'
import { Icon } from './ui'

/** By default only the main call and one tier of sub-calls are shown; the rest opens with a button. */
export const SHOWN_TIERS = 1

/**
 * A call and the calls inside it. The transaction's own call is the accented tag; each tier below is indented one
 * step further, with an arrow, so the main method and the tiers of sub-calls read apart.
 */
function CallTreeView({ node, tier = 0, maxTier, action }: { node: CallNode; tier?: number; maxTier: number; action?: ReactNode }) {
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4, paddingLeft: tier * 16, marginTop: tier === 0 ? 0 : 2 }}>
        {tier > 0 && <span className="subtle">↳</span>}
        <span className={tier === 0 ? 'tag tag-accent mono' : 'tag mono'} title={`${node.selector} · tier ${tier}`}>
          {node.name ?? node.selector}
        </span>
        {tier === 0 && action}
      </div>
      {tier < maxTier && node.children.map((child, i) => (
        <CallTreeView key={`${child.selector}-${i}`} node={child} tier={tier + 1} maxTier={maxTier} />
      ))}
    </>
  )
}

/** The calls below the shown tiers: those hidden under `maxTier` and everything under them. */
export function hiddenBelow(node: CallNode, tier: number, maxTier: number): number {
  return node.children.reduce((total, child) => total + (tier + 1 > maxTier
    ? 1 + hiddenBelow(child, tier + 1, Infinity)
    : hiddenBelow(child, tier + 1, maxTier)), 0)
}

/** A transaction's method as a call tree, with a button to open the tiers below the shown ones. `fallback` is shown without a tree. */
export function MethodTree({ tree, fallback }: { tree?: CallNode; fallback: ReactNode }) {
  const tr = useT()
  const [deep, setDeep] = useState(false)
  if (!tree) return <>{fallback}</>
  const hidden = hiddenBelow(tree, 0, SHOWN_TIERS)
  const label = deep ? tr('Show less') : tr('Show {count} more', { count: hidden })
  return (
    <CallTreeView
      node={tree}
      maxTier={deep ? Infinity : SHOWN_TIERS}
      action={hidden > 0 && (
        <button
          type="button" className="btn btn-ghost btn-sm" onClick={() => setDeep(!deep)}
          title={label} aria-label={label} style={{ padding: '0 4px', color: 'var(--text-muted)' }}
        >
          {deep ? <Icon.chevronUp /> : <Icon.chevronDown />}
        </button>
      )}
    />
  )
}

/**
 * The call tree of one transaction, read with the ABI of the contract it was sent to, then the saved ABIs and the
 * signature databases. `pending` while the ABI or the names are still being read.
 */
export function useTxCallTree(chainId: number, hash: Hex, input: Hex | undefined, to: Address | undefined) {
  const client = usePublicClient({ chainId })
  const abiVersion = useAbiFingerprint()
  const hasCall = Boolean(input && input.length >= 10)
  const target = useQuery({
    queryKey: ['tx-method-abi', chainId, to, abiVersion],
    enabled: Boolean(client && to && hasCall),
    queryFn: ({ signal }) => resolveAbi({ client: client! }, chainId, to!, { signal }),
    staleTime: TX_CACHE_MS,
    retry: false,
  })
  const waitingAbi = Boolean(to) && target.isPending
  const tree = useQuery({
    queryKey: ['tx-method-tree', chainId, hash, abiVersion, target.data?.abi?.length ?? 0],
    enabled: hasCall && !waitingAbi,
    queryFn: async ({ signal }) => {
      const [root] = await buildCallTrees(
        [{ input: input!, target: target.data?.abi, saved: libraryAbi(chainId) }],
        (selectors) => lookupSignatures({ selectors }, { signal }),
      )
      return root
    },
    staleTime: TX_CACHE_MS,
    retry: false,
  })
  return { tree: tree.data, pending: hasCall && (waitingAbi || tree.isPending) }
}
