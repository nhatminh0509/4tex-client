import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { usePublicClient } from 'wagmi'
import { formatUnits, zeroAddress, type Address, type Hex } from 'viem'
import { getV4Chain } from '../v4/chains'
import type { TokenInfo } from '../v4/tokens'
import type { SwapMode } from '../v4/router'
import { PoolInputError, detectPool, type PoolRef } from '../pools/pool-ref'
import { isSwappable } from '../pools/swap'
import { resolveRoute, type RouteHop } from '../pools/route'
import { routeId, withTwin, type CandidateRoute, type RankedRoute } from '../pools/auto-route'
import { useAutoRoutes } from '../hooks/use-auto-routes'
import { usePoolWhitelist } from '../lib/pool-whitelist'
import { navigate } from '../lib/hash-route'
import { useT } from '../lib/i18n'
import { PoolWhitelistPanel } from './pool-whitelist-panel'
import { usePoolStates } from './pool-state'
import { RouteForm } from './route-form'
import { SwapHistory } from './swap-history'
import { errorMessage, parseAmount, trimZeros } from './swap-settings'
import { Icon, TokenAvatar, shortHex, useDismissable } from './ui'

/** exactOut ranking buys this much extra of each intermediate token (the swap card uses its own slippage). */
const RANK_PAD_BPS = 50

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** True when the pool read on-chain now is the pool the whitelist describes. */
export function samePool(a: PoolRef, b: PoolRef): boolean {
  const tok = (x: TokenInfo, y: TokenInfo) => same(x.address, y.address) && x.decimals === y.decimals
  if (a.version !== b.version || !same(a.id, b.id) || a.chainId !== b.chainId || !tok(a.token0, b.token0) || !tok(a.token1, b.token1)) return false
  if (a.version === 'v3' && b.version === 'v3') return a.fee === b.fee && a.tickSpacing === b.tickSpacing
  if (a.version === 'v4' && b.version === 'v4') {
    const [x, y] = [a.key, b.key]
    return same(x.currency0, y.currency0) && same(x.currency1, y.currency1) && x.fee === y.fee && x.tickSpacing === y.tickSpacing && same(x.hooks, y.hooks)
  }
  return true
}

/** The tokens the whitelist can trade, with each native/wrapped twin, sorted by symbol. */
function tokenOptions(chainId: number, refs: readonly PoolRef[]): TokenInfo[] {
  const v4 = getV4Chain(chainId)
  const byAddress = new Map<string, TokenInfo>()
  const native: TokenInfo = { address: zeroAddress, symbol: v4.chain.nativeCurrency.symbol, decimals: v4.chain.nativeCurrency.decimals }
  for (const ref of refs) {
    for (const t of [ref.token0, ref.token1]) {
      byAddress.set(t.address.toLowerCase(), t)
      for (const twin of withTwin(v4, t.address)) {
        if (byAddress.has(twin.toLowerCase())) continue
        if (same(twin, zeroAddress)) byAddress.set(twin.toLowerCase(), native)
        else if (same(twin, v4.wrappedNative)) byAddress.set(twin.toLowerCase(), { address: v4.wrappedNative, symbol: `W${native.symbol}`, decimals: 18 })
      }
    }
  }
  return [...byAddress.values()].sort((a, b) => a.symbol.localeCompare(b.symbol) || a.address.localeCompare(b.address))
}

export function SmartSwapPage({ chainId, tokenIn, tokenOut, onConnect }: {
  chainId: number
  tokenIn?: Address
  tokenOut?: Address
  onConnect: () => void
}) {
  const tr = useT()
  const v4 = getV4Chain(chainId)
  const client = usePublicClient({ chainId })
  const whitelist = usePoolWhitelist(chainId)
  const refs = useMemo(() => whitelist.map((p) => p.ref), [whitelist])
  const tokens = useMemo(() => tokenOptions(chainId, refs), [chainId, refs])
  const tokenOf = (a?: Address) => (a ? tokens.find((t) => same(t.address, a)) : undefined)
  const tIn = tokenOf(tokenIn)
  const tOut = tokenOf(tokenOut)

  const [amountText, setAmountText] = useState('')
  const [mode, setMode] = useState<SwapMode>('exactIn')
  const [pinned, setPinned] = useState<string>()
  const [historyVersion, setHistoryVersion] = useState(0)
  // A route the user picked stays picked until the tokens or the whitelist change.
  const contextKey = `${tIn?.address ?? ''}>${tOut?.address ?? ''}|${whitelist.map((p) => p.id).join(',')}`
  const [pinnedFor, setPinnedFor] = useState(contextKey)
  if (pinnedFor !== contextKey) {
    setPinnedFor(contextKey)
    setPinned(undefined)
  }

  const exactTok = mode === 'exactIn' ? tIn : tOut
  const amount = exactTok ? parseAmount(amountText, exactTok.decimals) : undefined
  const pools = useMemo(() => whitelist.map((p) => ({ ref: p.ref, hookData: p.hookData })), [whitelist])
  const auto = useAutoRoutes(chainId, pools, { tokenIn: tIn?.address, tokenOut: tOut?.address, mode, amount, padBps: RANK_PAD_BPS })

  // The rows of the ranking: quoted when an amount is typed, otherwise the routes worth quoting, fewest hops first.
  // Routes whose quote failed are left out: they cannot be swapped at this amount.
  const ranked: (CandidateRoute & Partial<RankedRoute>)[] = auto.data?.ranked ?? auto.candidates ?? []
  const rows = ranked.filter((r) => r.error === undefined)
  const failedCount = ranked.length - rows.length
  const chosen = rows.find((r) => routeId(r.hops) === pinned) ?? rows[0]
  const chosenId = chosen ? routeId(chosen.hops) : ''

  const setTokens = (a?: Address, b?: Address) => navigate({ view: 'smart-swap', chainId, tokenIn: a, tokenOut: b }, { replace: true })
  // Picking the token already on the other side swaps the two, as the panels of a swap card do.
  const pickIn = (a?: Address) => setTokens(a, a && tOut && same(a, tOut.address) ? tIn?.address : tOut?.address)
  const pickOut = (a?: Address) => setTokens(a && tIn && same(a, tIn.address) ? tOut?.address : tIn?.address, a)
  const pickers = {
    pay: <TokenPicker chainId={chainId} label={tr('Token you pay')} tokens={tokens} value={tIn} onChange={pickIn} />,
    receive: <TokenPicker chainId={chainId} label={tr('Token you receive')} tokens={tokens} value={tOut} onChange={pickOut} />,
  }
  const amountProp = { text: amountText, mode, onChange: (text: string, m: SwapMode) => { setAmountText(text); setMode(m) } }
  /** The swap card before a route can be swapped: the same panels, to pick the tokens and type the amount. */
  const shell = (note?: ReactNode) => (
    <SwapShell
      pickers={pickers} amount={amountProp} tokenIn={tIn} tokenOut={tOut} note={note}
      onFlip={() => { setTokens(tOut?.address, tIn?.address); setMode(mode === 'exactIn' ? 'exactOut' : 'exactIn') }}
    />
  )

  return (
    <>
      <div className="intro">
        <h1>{tr('Smart swap')}</h1>
        <p className="muted">{tr('Keep a whitelist of pools you trust. Pick two tokens and an amount: every route of up to four pools in the whitelist is quoted, the best one is chosen, and you swap it through the Universal Router.')}</p>
      </div>

      <PoolWhitelistPanel chainId={chainId} pools={whitelist} />

      {whitelist.length > 0 && (tIn && tOut && chosen ? (
        <ChosenRoute
          key={chosenId}
          chainId={chainId} client={client} route={chosen} tokenIn={tIn} tokenOut={tOut}
          hookDataOf={(ref) => whitelist.find((p) => same(p.id, ref.id))?.hookData ?? '0x'}
          amount={amountProp}
          pickers={pickers}
          shell={shell}
          onFlip={() => setTokens(tOut.address, tIn.address)}
          onSwapped={() => {
            setPinned(chosenId)
            setHistoryVersion((v) => v + 1)
            auto.refetch()
          }}
          onConnect={onConnect}
          v4Name={v4.chain.name}
        />
      ) : shell(!tIn || !tOut ? tr('Choose the token you pay and the token you receive.') : auto.isLoading ? undefined : failedCount > 0 ? tr('No route could be quoted for this amount.') : tr('No route connects these tokens through the whitelisted pools.')))}

      {tIn && tOut && (
        <RouteTable
          chainId={chainId} rows={rows} failedCount={failedCount} chosenId={chosenId} mode={mode} amount={amount}
          loading={auto.isLoading} total={auto.found?.length ?? 0} quoted={auto.candidates?.length ?? 0} truncated={auto.truncated}
          statesError={auto.statesError} onPick={setPinned}
        />
      )}

      <SwapHistory chainId={chainId} version={historyVersion} />
    </>
  )
}

/** A swap panel's token, picked from the tokens the whitelist trades: a token pill that opens a searchable list. */
function TokenPicker({ chainId, label, tokens, value, onChange }: {
  chainId: number
  label: string
  tokens: readonly TokenInfo[]
  value?: TokenInfo
  onChange: (address: Address | undefined) => void
}) {
  const tr = useT()
  const menu = useDismissable<HTMLSpanElement>()
  const [search, setSearch] = useState('')
  const q = search.trim().toLowerCase()
  const shown = q ? tokens.filter((t) => t.symbol.toLowerCase().includes(q) || t.address.toLowerCase().includes(q)) : tokens
  return (
    <span className="popover-anchor" ref={menu.ref} style={{ flex: 'none' }}>
      <button
        type="button" className="token-pill token-pick" aria-label={label} aria-haspopup="listbox" aria-expanded={menu.open}
        onClick={() => { setSearch(''); menu.setOpen(!menu.open) }}
      >
        {value && <TokenAvatar chainId={chainId} symbol={value.symbol} address={value.address} />}
        {value ? value.symbol : tr('Select token')}
        <Icon.chevronDown />
      </button>
      {menu.open && (
        <div className="popover token-menu" role="listbox" aria-label={label}>
          <input
            type="search" className="input" autoFocus spellCheck={false} autoComplete="off" value={search}
            placeholder={tr('Search by symbol or address')} aria-label={tr('Search by symbol or address')} onChange={(e) => setSearch(e.target.value)}
          />
          <div className="token-menu-list">
            {shown.map((t) => {
              const selected = !!value && same(t.address, value.address)
              return (
                <button
                  key={t.address} type="button" role="option" aria-selected={selected} className="token-option"
                  onClick={() => { onChange(t.address); menu.setOpen(false) }}
                >
                  <TokenAvatar chainId={chainId} symbol={t.symbol} address={t.address} size={28} />
                  <span className="token-option-text">
                    <span>{t.symbol}</span>
                    <span className="muted mono">{shortHex(t.address)}</span>
                  </span>
                </button>
              )
            })}
            {shown.length === 0 && <span className="muted" style={{ padding: 'var(--space-2)' }}>{tr('No token matches.')}</span>}
          </div>
        </div>
      )}
    </span>
  )
}

/** The swap card's panels before a route is ready: the tokens can be picked and the amount typed on either side. */
function SwapShell({ pickers, amount, tokenIn, tokenOut, note, onFlip }: {
  pickers: { pay: ReactNode; receive: ReactNode }
  amount: { text: string; mode: SwapMode; onChange: (text: string, mode: SwapMode) => void }
  tokenIn?: TokenInfo
  tokenOut?: TokenInfo
  note?: ReactNode
  onFlip: () => void
}) {
  const tr = useT()
  const edit = (side: SwapMode) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value.replace(',', '.')
    if (text !== '' && !/^\d*\.?\d*$/.test(text)) return
    amount.onChange(text, side)
  }
  const panel = (side: SwapMode, id: string, label: string, picker: ReactNode, token?: TokenInfo) => (
    <div className="swap-panel">
      <label className="swap-panel-label" htmlFor={id}>{label}</label>
      <div className="swap-panel-row">
        <input
          id={id} className="amount-input" inputMode="decimal" autoComplete="off" placeholder="0" disabled={!token}
          value={amount.mode === side ? amount.text : ''} onChange={edit(side)}
        />
        {picker}
      </div>
    </div>
  )
  return (
    <section className="card card-raised" aria-label={tr('Swap')}>
      <div className="card-head"><h2 className="card-title">{tr('Swap')}</h2></div>
      {panel('exactIn', 'smart-pay', tr('You pay'), pickers.pay, tokenIn)}
      <div className="flip-wrap">
        <button className="flip-btn" aria-label={tr('Reverse the tokens')} disabled={!tokenIn && !tokenOut} onClick={onFlip}><Icon.arrowDown /></button>
      </div>
      {panel('exactOut', 'smart-receive', tr('You receive'), pickers.receive, tokenOut)}
      {note && <p className="muted" role="status">{note}</p>}
    </section>
  )
}

/** The tokens along a route, with the version of each pool between them. */
function RouteLabel({ chainId, hops }: { chainId: number; hops: readonly RouteHop[] }) {
  const tr = useT()
  return (
    <span className="cluster" style={{ gap: 'var(--space-1)' }}>
      <TokenAvatar chainId={chainId} symbol={hops[0].tokenIn.symbol} address={hops[0].tokenIn.address} size={18} />
      <span>{hops[0].tokenIn.symbol}</span>
      {hops.map((h, i) => (
        <span key={i} className="cluster" style={{ gap: 'var(--space-1)' }}>
          {h.bridge && <span className="tag tag-accent">{h.bridge === 'wrap' ? tr('wrap') : tr('unwrap')}</span>}
          <span className="tag">→ {h.ref.version}</span>
          <TokenAvatar chainId={chainId} symbol={h.tokenOut.symbol} address={h.tokenOut.address} size={18} />
          <span>{h.tokenOut.symbol}</span>
        </span>
      ))}
    </span>
  )
}

function RouteTable({ chainId, rows, failedCount, chosenId, mode, amount, loading, total, quoted, truncated, statesError, onPick }: {
  chainId: number
  rows: (CandidateRoute & Partial<RankedRoute>)[]
  /** Quoted routes hidden because their quote failed. */
  failedCount: number
  chosenId: string
  mode: SwapMode
  amount?: bigint
  loading: boolean
  total: number
  quoted: number
  truncated: boolean
  statesError: unknown
  onPick: (id: string) => void
}) {
  const tr = useT()
  if (!loading && total === 0) {
    return <div className="notice notice-info" role="status">{tr('No route connects these tokens through the whitelisted pools.')}</div>
  }
  return (
    <section className="card" aria-label={tr('Routes')}>
      <div className="card-head">
        <div className="cluster">
          <h2 className="card-title">{tr('Routes')}</h2>
          <span className="tag">{amount ? tr('{quoted} of {total} quoted', { quoted, total }) : tr('{count} routes', { count: total })}</span>
          {loading && <span className="spinner" aria-hidden />}
        </div>
      </div>
      {(truncated || quoted < total) && (
        <p className="muted">{truncated
          ? tr('The whitelist has too many routes between these tokens: the search stopped early, and only the routes with the best spot price are quoted.')
          : tr('Only the routes with the best spot price are quoted; routes through empty pools are left out.')}</p>
      )}
      {!!statesError && <div className="field-error" role="alert">{tr('Could not read every pool state: {error}', { error: errorMessage(statesError).split('\n')[0] })}</div>}
      {!amount && <p className="muted">{tr('Enter an amount to quote and rank the routes.')}</p>}
      {failedCount > 0 && <p className="muted">{tr('{count} routes could not be quoted and are hidden.', { count: failedCount })}</p>}
      <div className="stack" role="radiogroup" aria-label={tr('Routes')}>
        {rows.map((r, i) => {
          const id = routeId(r.hops)
          const last = r.hops[r.hops.length - 1]
          const value = r.amounts ? (mode === 'exactIn' ? r.amounts[r.amounts.length - 1] : r.amounts[0]) : undefined
          const valueTok = mode === 'exactIn' ? last.tokenOut : r.hops[0].tokenIn
          return (
            <div
              key={id} className="pool-strip"
              style={{ flexDirection: 'column', alignItems: 'stretch', gap: 'var(--space-1)', borderColor: id === chosenId ? 'var(--accent)' : undefined }}
            >
              <button
                role="radio" aria-checked={id === chosenId} onClick={() => onPick(id)}
                style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', textAlign: 'left', cursor: 'pointer', border: 0, background: 'none', padding: 0 }}
              >
                <span className="pool-strip-main">
                  <RouteLabel chainId={chainId} hops={r.hops} />
                </span>
                <span className="stack" style={{ alignItems: 'flex-end', gap: 2 }}>
                  {value !== undefined && <span className="num">{trimZeros(formatUnits(value, valueTok.decimals), 6)} {valueTok.symbol}</span>}
                  <span className="cluster">
                    <span className="tag">{tr('{count} pools', { count: r.hops.length })}</span>
                    {r.diffBps === 0 && i === 0 && value !== undefined && <span className="tag tag-success">{tr('Best')}</span>}
                    {r.diffBps !== undefined && r.diffBps > 0 && <span className="tag tag-warning">-{(r.diffBps / 100).toFixed(2)}%</span>}
                  </span>
                </span>
              </button>
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** The chosen route, checked on-chain again, and its swap card. */
function ChosenRoute({ chainId, client, route, tokenIn, tokenOut, hookDataOf, amount, pickers, shell, onFlip, onSwapped, onConnect, v4Name }: {
  chainId: number
  client: ReturnType<typeof usePublicClient>
  route: CandidateRoute
  tokenIn: TokenInfo
  tokenOut: TokenInfo
  hookDataOf: (ref: PoolRef) => Hex
  amount: { text: string; mode: SwapMode; onChange: (text: string, mode: SwapMode) => void }
  pickers: { pay: ReactNode; receive: ReactNode }
  /** The card with its panels only, for while the route is not ready to swap. */
  shell: (note?: ReactNode) => ReactNode
  onFlip: () => void
  onSwapped: () => void
  onConnect: () => void
  v4Name: string
}) {
  const tr = useT()
  const v4 = getV4Chain(chainId)
  const listed = route.path.pools
  // The whitelist (and the shared sheet behind it) only names the pools: what is swapped is what the chain says now.
  const verified = useQuery({
    queryKey: ['smart-swap-verify', chainId, listed.map((p) => `${p.version}:${p.id}`).join(',')],
    enabled: !!client,
    retry: false,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // A pool the lookup rejects is not the pool listed; any other failure (the RPC) is an error to retry, not a mismatch.
      const found = await Promise.all(listed.map((p) => detectPool(client!, v4, p.id).catch((e: unknown) => {
        if (e instanceof PoolInputError) return e
        throw e
      })))
      const bad = found.findIndex((f, i) => f instanceof PoolInputError || !samePool(f as PoolRef, listed[i]))
      return { refs: found as PoolRef[], bad }
    },
  })
  const refs = verified.data && verified.data.bad < 0 ? verified.data.refs : undefined
  const hops = useMemo(() => {
    if (!refs) return undefined
    try {
      return resolveRoute(refs, v4, route.path.start)
    } catch {
      return undefined
    }
  }, [refs, v4, route.path.start])
  const states = usePoolStates(chainId, refs ?? [])
  const [hookData, setHookData] = useState<string[]>(() => listed.map(hookDataOf))
  // Native currency at the wrapped-native end the user asked for as native.
  const wantsNative = (hops?.length ?? 0) > 0 && (
    (same(tokenIn.address, zeroAddress) && same(hops![0].tokenIn.address, v4.wrappedNative))
    || (same(tokenOut.address, zeroAddress) && same(hops![hops!.length - 1].tokenOut.address, v4.wrappedNative)))
  const endsElsewhere = hops && !same(hops[hops.length - 1].tokenOut.address, tokenOut.address) && !wantsNative
  const startsElsewhere = hops && !same(hops[0].tokenIn.address, tokenIn.address) && !wantsNative

  if (verified.isLoading) return shell(<span className="cluster"><span className="spinner" aria-hidden /> {tr('Checking the pools of the route on {chain}', { chain: v4Name })}</span>)
  if (verified.error) return shell(<span className="field-error" role="alert">{tr('Could not check the pools of the route: {error}', { error: errorMessage(verified.error).split('\n')[0] })}</span>)
  if (verified.data && verified.data.bad >= 0) {
    const p = listed[verified.data.bad]
    return shell(
      <span className="field-error" role="alert">
        {tr('Pool {n} of this route ({pool}) is not what the whitelist says it is. Remove it from the whitelist and add it again.', { n: verified.data.bad + 1, pool: `${p.token0.symbol}/${p.token1.symbol} ${p.version}` })}
      </span>,
    )
  }
  if (!hops) return shell()
  const allRead = states.every((s) => s.data)
  return (
    <>
      {startsElsewhere && (
        <div className="notice notice-info" role="status">
          {tr('This route starts from {symbol}: you pay {symbol}, not {wanted}.', { symbol: hops[0].tokenIn.symbol, wanted: tokenIn.symbol })}
        </div>
      )}
      {endsElsewhere && (
        <div className="notice notice-info" role="status">
          {tr('This route ends in {symbol}: you receive {symbol}, not {wanted}.', { symbol: hops[hops.length - 1].tokenOut.symbol, wanted: tokenOut.symbol })}
        </div>
      )}
      {!allRead ? shell(states.some((s) => s.error)
        ? <span className="field-error" role="alert">{tr('Could not read the pool state.')}</span>
        : <span className="cluster"><span className="spinner" aria-hidden /> {tr('Reading pool state')}</span>) : (
        <RouteForm
          chainId={chainId}
          hops={hops}
          disabled={states.some((s) => !isSwappable(s.data!))}
          hookData={hookData}
          onHookData={(i, value) => setHookData(hookData.map((h, j) => (j === i ? value : h)))}
          onFlip={onFlip}
          onSwapped={() => {
            states.forEach((s) => s.refetch())
            onSwapped()
          }}
          onConnect={onConnect}
          amount={amount}
          initialNative={wantsNative}
          tokenPickers={pickers}
        />
      )}
    </>
  )
}
