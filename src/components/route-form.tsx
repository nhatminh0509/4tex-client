import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAccount, usePublicClient, useSwitchChain, useWalletClient } from 'wagmi'
import { formatUnits, isHex, zeroAddress, type Abi, type Address, type Hex } from 'viem'
import { getV4Chain } from '../v4/chains'
import { balanceOf, type TokenInfo } from '../v4/tokens'
import { applySlippage, type SwapMode } from '../v4/router'
import { deadlineIn, executeCall } from '../v4/execute'
import { decodeRevert, revertDataOf, type RevertFrame } from '../v4/errors'
import { revertDataOfTx, userDelta } from '../v4/result'
import { poolFeeLabel } from '../pools/pool-ref'
import { poolSwapEvents } from '../pools/swap'
import { RouteQuoteError, buildRoutePlan, paysNative, type RouteHop } from '../pools/route'
import { useRouteQuote } from '../hooks/use-route-quote'
import { useApprovals } from '../hooks/use-approvals'
import { loadAbiRecord, useAbiStoreVersion, type AbiRecord } from '../lib/abi-store'
import { useT } from '../lib/i18n'
import { saveSwapHistory } from '../lib/swap-history'
import { AbiInput } from './abi-assign'
import { QuoteError } from './swap-form'
import { FORCE_SEND_GAS, SwapSettingsButton, errorMessage as message, fmtRate, parseAmount, parseLimit, trimZeros, useSwapSettings } from './swap-settings'
import { TxResult, type TxOutcome } from './tx-result'
import { Icon, TokenAvatar, UsdValue } from './ui'

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const validHex = (h: string) => isHex(h) && h.length % 2 === 0

/** The hook of a hop's pool, when it is a v4 pool with one. */
const hookOf = (hop?: RouteHop): Address | undefined =>
  hop?.ref.version === 'v4' && hop.ref.key.hooks !== zeroAddress ? hop.ref.key.hooks : undefined

/**
 * The swap card for a route of several pools: the same panels, settings, details and result as the one-pool
 * card, with one Universal Router call through every pool.
 */
/** The typed amount and which side it is on, when the page around the card keeps them. */
export type ControlledAmount = { text: string; mode: SwapMode; onChange: (text: string, mode: SwapMode) => void }

/** The typed amount and mode: kept by the card, or by the page when it passes `amount`. */
function useAmountState(controlled?: ControlledAmount) {
  const [ownMode, setOwnMode] = useState<SwapMode>('exactIn')
  const [ownText, setOwnText] = useState('')
  const mode = controlled ? controlled.mode : ownMode
  const amountText = controlled ? controlled.text : ownText
  const set = (text: string, nextMode: SwapMode) => {
    if (controlled) controlled.onChange(text, nextMode)
    else {
      setOwnText(text)
      setOwnMode(nextMode)
    }
  }
  return { mode, amountText, set }
}

export function RouteForm({ chainId, hops, disabled, hookData, onHookData, onFlip, onSwapped, onConnect, amount: controlledAmount, initialNative = true, tokenPickers }: {
  chainId: number
  hops: RouteHop[]
  /** A pool of the route cannot be swapped (empty v2 pair, uninitialized v3/v4 pool). */
  disabled: boolean
  /** hookData typed per hop (only v4 hops use it). */
  hookData: string[]
  onHookData: (hop: number, value: string) => void
  /** Reverses the route; the typed amount stays on the same token, so it moves to the other panel. */
  onFlip: () => void
  onSwapped: () => void
  onConnect: () => void
  /** The typed amount and mode, when the page keeps them (to rank routes before one is chosen). */
  amount?: ControlledAmount
  /** Whether a wrapped-native end starts as native currency. */
  initialNative?: boolean
  /** Token pickers shown in place of each panel's token, when the page chooses the tokens (native or wrapped included). */
  tokenPickers?: { pay: ReactNode; receive: ReactNode }
}) {
  const tr = useT()
  const v4 = getV4Chain(chainId)
  const client = usePublicClient({ chainId })
  const { address, chainId: walletChainId } = useAccount()
  const { data: wallet } = useWalletClient({ chainId })
  const { switchChain, isPending: switching } = useSwitchChain()
  const settings = useSwapSettings()
  const { slippagePct, slippageBps, slippageValid, deadlineMin, deadlineValid, gasLimit, gasValid } = settings
  const [detailsOpen, setDetailsOpen] = useState(false)

  const { mode, amountText, set: setAmount } = useAmountState(controlledAmount)
  const [manualLimitText, setManualLimitText] = useState('')
  const [useNative, setUseNative] = useState(initialNative)
  const [busy, setBusy] = useState('')
  const [outcome, setOutcome] = useState<TxOutcome>()
  const n = hops.length
  // A result belongs to the route it was sent on.
  const routeKey = hops.map((h) => `${h.ref.id}:${h.zeroForOne}`).join(',')
  useEffect(() => setOutcome(undefined), [routeKey, chainId])

  const hookDataValid = hookData.every(validHex)
  const hookHex = hookData.map((h) => (validHex(h) ? h : '0x') as Hex)
  // The ABIs aliased to the route's hooks name their custom errors. Read for every hop, whatever the route's length.
  const abiVersion = useAbiStoreVersion()
  const hookAbis = useMemo<(AbiRecord | undefined)[]>(
    () => hops.map((h) => {
      const address = hookOf(h)
      return address ? loadAbiRecord(chainId, address) : undefined
    }),
    [hops, chainId, abiVersion],
  )
  const extraAbis: Abi[] = hookAbis.flatMap((a) => (a?.abi ? [a.abi] : []))

  // Native currency at either end, when that end is the wrapped native token (the router wraps/unwraps).
  const nativeToken: TokenInfo = { address: zeroAddress, symbol: v4.chain.nativeCurrency.symbol, decimals: v4.chain.nativeCurrency.decimals }
  const canNative = (t: TokenInfo) => v4.nativeWrap !== false && sameAddress(t.address, v4.wrappedNative)
  const payNative = useNative && canNative(hops[0].tokenIn)
  const receiveNative = useNative && canNative(hops[n - 1].tokenOut)
  const tokIn = payNative ? nativeToken : hops[0].tokenIn
  const tokOut = receiveNative ? nativeToken : hops[n - 1].tokenOut
  const exactTok = mode === 'exactIn' ? tokIn : tokOut
  const limitTok = mode === 'exactIn' ? tokOut : tokIn
  const spend = paysNative(hops, { payNative }) ? zeroAddress : hops[0].tokenIn.address

  const amount = parseAmount(amountText, exactTok.decimals)
  const quote = useRouteQuote(chainId, hops, { mode, amount, hookData: hookHex, padBps: slippageValid ? slippageBps : 0 })
  const quoted = quote.data?.amounts
  // When a pool's quote reverts, an exact input can still be sent with a minimum received typed by hand: later
  // pools spend whatever the router holds, so no intermediate amount is needed. Exact output needs every one.
  const manualLimit = quote.error && mode === 'exactIn' && manualLimitText.trim() ? parseLimit(manualLimitText, limitTok.decimals) : undefined
  const amounts = quoted ?? (manualLimit !== undefined && amount ? [amount, ...hops.map(() => 0n)] : undefined)
  const limit = quoted && slippageValid
    ? mode === 'exactIn' ? applySlippage(quoted[n], 'exactIn', slippageBps) : applySlippage(quoted[0], 'exactOut', slippageBps)
    : manualLimit
  const maxIn = mode === 'exactIn' ? amount : limit

  const balance = useQuery({
    queryKey: ['balance', chainId, spend, address, outcome?.kind === 'mined' ? outcome.hash : ''],
    enabled: !!client && !!address,
    queryFn: () => balanceOf(client!, spend, address!),
  })
  const approvals = useApprovals(chainId, spend, address, maxIn, tokIn.symbol)

  const wrongChain = !!address && walletChainId !== chainId
  const quoteError = quote.error instanceof RouteQuoteError ? quote.error : undefined
  const blockers = [
    !address && tr('Connect a wallet'),
    wrongChain && tr('Switch your wallet to chain {id}', { id: chainId }),
    disabled && tr('A pool of the route cannot be swapped'),
    !amount && tr('Enter an amount'),
    !hookDataValid && tr('hookData must be even-length hex starting with 0x'),
    !slippageValid && tr('Slippage must be between 0 and 100%'),
    !deadlineValid && tr('Deadline must be positive'),
    !gasValid && tr('Gas limit must be a positive whole number'),
    amount && !quoted && !quote.error && tr('Waiting for quote'),
    quote.error && limit === undefined && (mode === 'exactIn'
      ? tr('Quote failed: enter {what} by hand', { what: tr('a minimum received') })
      : tr('Quote failed: exact output needs every pool to quote')),
    approvals.isLoading && tr('Checking approvals'),
    approvals.error && tr('Could not read approvals: {error}', { error: message(approvals.error).split('\n')[0] }),
    approvals.data?.length && tr('Approvals pending'),
    balance.data !== undefined && maxIn !== undefined && balance.data < maxIn && tr('Insufficient {symbol} balance', { symbol: tokIn.symbol }),
  ].filter(Boolean) as string[]

  async function approve(step: NonNullable<typeof approvals.data>[number]) {
    if (!wallet || !client || !address) return
    setBusy(step.label)
    try {
      const hash = await wallet.writeContract({ ...step.request, account: address, chain: v4.chain } as Parameters<typeof wallet.writeContract>[0])
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') setOutcome({ kind: 'send-failed', message: tr('{label} reverted (tx {hash})', { label: step.label, hash }) })
    } catch (e) {
      setOutcome({ kind: 'send-failed', message: message(e) })
    } finally {
      await approvals.refetch()
      setBusy('')
    }
  }

  async function swap(force: boolean) {
    if (!wallet || !client || !address || !amounts || limit === undefined || blockers.length) return
    setOutcome(undefined)
    let call
    try {
      call = executeCall(v4, buildRoutePlan(hops, v4, { mode, amounts, limit, hookData: hookHex, payNative, receiveNative }), deadlineIn(Number(deadlineMin)))
    } catch (e) {
      setOutcome({ kind: 'send-failed', message: message(e) })
      return
    }
    if (!force) {
      setBusy('Simulating')
      try {
        await client.simulateContract({ ...call, account: address })
      } catch (err) {
        const data = revertDataOf(err)
        setOutcome({ kind: 'simulation-failed', frames: data ? decodeRevert(data, extraAbis) : [], message: message(err) })
        setBusy('')
        return
      }
    }
    setBusy('Waiting for wallet')
    const gas = force ? (gasLimit ?? FORCE_SEND_GAS) : gasLimit
    let hash: Hex
    try {
      hash = await wallet.writeContract({ ...call, account: address, chain: v4.chain, ...(gas !== undefined ? { gas } : {}) })
    } catch (e) {
      setOutcome({ kind: 'send-failed', message: message(e) })
      setBusy('')
      return
    }
    setBusy('Waiting for receipt')
    try {
      const receipt = await client.waitForTransactionReceipt({ hash })
      const [deltaIn, deltaOut, frames] = await Promise.all([
        userDelta(client, receipt, tokIn.address, address).catch(() => undefined),
        userDelta(client, receipt, tokOut.address, address).catch(() => undefined),
        receipt.status === 'reverted'
          ? revertDataOfTx(client, hash).then((d) => (d ? decodeRevert(d, extraAbis) : [])).catch((): RevertFrame[] => [])
          : Promise.resolve([] as RevertFrame[]),
      ])
      // A pool used twice in the route has all its events listed once.
      const pools = hops.map((h) => h.ref).filter((p, i, all) => all.findIndex((q) => sameAddress(q.id, p.id)) === i)
      setOutcome({
        kind: 'mined', hash, receipt, zeroForOne: hops[0].zeroForOne, mode, requested: amount!, tokenIn: tokIn, tokenOut: tokOut,
        swaps: pools.flatMap((pool) => poolSwapEvents(pool, v4, receipt).map((event) => ({ pool, event }))),
        deltaIn, deltaOut, frames,
      })
      const requestedToken = mode === 'exactIn' ? tokIn : tokOut
      saveSwapHistory(chainId, {
        hash, chainId, at: Date.now(), status: receipt.status === 'success' ? 'success' : 'reverted',
        pool: pools.map((p) => `${p.token0.symbol}/${p.token1.symbol} ${p.version}`).join(' → '),
        summary: `${tokIn.symbol} → ${tokOut.symbol}, ${mode === 'exactIn' ? 'exact in' : 'exact out'} ${trimZeros(formatUnits(amount!, requestedToken.decimals))} ${requestedToken.symbol}`,
      })
      onSwapped()
      await Promise.all([approvals.refetch(), quote.refetch(), balance.refetch()])
    } catch (e) {
      setOutcome({ kind: 'send-failed', message: tr('Transaction {hash} sent, but reading its receipt failed: {error}', { hash, error: message(e) }) })
    } finally {
      setBusy('')
    }
  }

  // Typing in "You pay" makes it exact input; typing in "You receive" makes it exact output.
  const edit = (side: SwapMode) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value.replace(',', '.')
    if (text !== '' && !/^\d*\.?\d*$/.test(text)) return
    setAmount(text, side)
  }
  const flip = () => {
    setOutcome(undefined)
    onFlip()
    setAmount(amountText, mode === 'exactIn' ? 'exactOut' : 'exactIn')
  }

  const fmt = (v: bigint, t: TokenInfo) => trimZeros(formatUnits(v, t.decimals), 6)
  // The side the user did not type shows the quote.
  const quotedText = quoted ? trimZeros(formatUnits(mode === 'exactIn' ? quoted[n] : quoted[0], limitTok.decimals)) : ''
  const payValue = mode === 'exactIn' ? amountText : quotedText
  const receiveValue = mode === 'exactOut' ? amountText : quotedText
  const quoting = !!amount && quote.isFetching && !quoted
  const rate = quoted && quoted[0] > 0n
    ? Number(formatUnits(quoted[n], tokOut.decimals)) / Number(formatUnits(quoted[0], tokIn.decimals))
    : undefined
  // One switch for both ends, as on the one-pool card: native currency or the wrapped token.
  const nativeToggle = (wrapped: string, label: string) => (
    <div className="segmented" role="group" aria-label={label}>
      <button aria-pressed={useNative} onClick={() => setUseNative(true)}>{nativeToken.symbol}</button>
      <button aria-pressed={!useNative} onClick={() => setUseNative(false)}>{wrapped}</button>
    </div>
  )
  const customHookData = hookData.some((h, i) => hops[i]?.ref.version === 'v4' && validHex(h) && h !== '0x')

  const pendingStep = approvals.data?.[0]
  const primary: { label: ReactNode; onClick?: () => void; enabled: boolean } =
    busy ? { label: <><span className="spinner" aria-hidden /> {tr(busy)}</>, enabled: false }
      : !address ? { label: tr('Connect wallet'), onClick: onConnect, enabled: true }
        : wrongChain ? { label: switching ? tr('Switching network') : tr('Switch to {chain}', { chain: v4.chain.name }), onClick: () => switchChain({ chainId }), enabled: !switching }
          : pendingStep && blockers.every((b) => b === tr('Approvals pending'))
            ? { label: approvals.data!.length > 1 ? tr('{label} (1 of {count})', { label: pendingStep.label, count: approvals.data!.length }) : pendingStep.label, onClick: () => approve(pendingStep), enabled: true }
            : blockers.length ? { label: blockers[0], enabled: false }
              : { label: tr('Swap'), onClick: () => swap(false), enabled: true }

  return (
    <>
      <section className="card card-raised" aria-label={tr('Swap')}>
        <div className="card-head">
          <div className="cluster">
            <h2 className="card-title">{tr('Swap')}</h2>
            <span className="tag">{tr('{count} pools', { count: n })}</span>
            {customHookData && <span className="tag tag-accent">{tr('hookData set')}</span>}
            {!hookDataValid && <span className="tag tag-danger">{tr('Invalid hookData')}</span>}
          </div>
          <SwapSettingsButton s={settings}>
            {hops.map((hop, i) => hop.ref.version === 'v4' && (
              <div key={i} className="field">
                <label className="field-label" htmlFor={`hookdata-${i}`}>{tr('Pool {n}', { n: i + 1 })} · hookData (hex)</label>
                <input id={`hookdata-${i}`} className="input mono" spellCheck={false} value={hookData[i] ?? '0x'} onChange={(e) => onHookData(i, e.target.value.trim())} />
                {!validHex(hookData[i] ?? '0x') && <span className="field-error">{tr('Even-length hex starting with 0x.')}</span>}
                {hookOf(hop) && (
                  <>
                    <span className="field-label">
                      {hookAbis[i]?.abi
                        ? tr('Hook ABI for error names ({count} errors)', { count: hookAbis[i]!.abi!.filter((x) => x.type === 'error').length })
                        : tr('Hook ABI for error names')}
                    </span>
                    <AbiInput chainId={chainId} address={hookOf(hop)!} />
                    {hookAbis[i]?.error && <span className="field-error">{hookAbis[i]!.error}</span>}
                  </>
                )}
              </div>
            ))}
          </SwapSettingsButton>
        </div>

        <div className="swap-panel">
          <label className="swap-panel-label" htmlFor="route-pay">{tr('You pay')}{mode === 'exactOut' && amountText ? ` (${tr('estimated')})` : ''}</label>
          <div className="swap-panel-row">
            <input
              id="route-pay" className={`amount-input${mode === 'exactOut' ? ' is-quoted' : ''}`}
              inputMode="decimal" autoComplete="off" placeholder="0" value={payValue} onChange={edit('exactIn')}
            />
            {tokenPickers?.pay ?? <span className="token-pill"><TokenAvatar chainId={chainId} symbol={tokIn.symbol} address={tokIn.address} />{tokIn.symbol}</span>}
          </div>
          <div className="swap-panel-foot">
            <span className="cluster">
              {!tokenPickers && canNative(hops[0].tokenIn) && nativeToggle(hops[0].tokenIn.symbol, tr('Pay as'))}
              <UsdValue chainId={chainId} token={tokIn.address} amount={payValue} />
              {mode === 'exactOut' && quoting ? tr('Fetching quote…') : ''}
            </span>
            {balance.data !== undefined && (
              <span className="cluster num">
                {tr('Balance')} {fmt(balance.data, tokIn)}
                {balance.data > 0n && tokIn.address !== zeroAddress && (
                  <button className="link-btn" onClick={() => setAmount(formatUnits(balance.data!, tokIn.decimals), 'exactIn')}>{tr('Max')}</button>
                )}
              </span>
            )}
          </div>
        </div>

        <div className="flip-wrap">
          <button className="flip-btn" aria-label={tr('Swap direction: {from} to {to}', { from: tokOut.symbol, to: tokIn.symbol })} onClick={flip}><Icon.arrowDown /></button>
        </div>

        <div className="swap-panel">
          <label className="swap-panel-label" htmlFor="route-receive">{tr('You receive')}{mode === 'exactIn' && amountText ? ` (${tr('estimated')})` : ''}</label>
          <div className="swap-panel-row">
            <input
              id="route-receive" className={`amount-input${mode === 'exactIn' ? ' is-quoted' : ''}`}
              inputMode="decimal" autoComplete="off" placeholder="0" value={receiveValue} onChange={edit('exactOut')}
            />
            {tokenPickers?.receive ?? <span className="token-pill"><TokenAvatar chainId={chainId} symbol={tokOut.symbol} address={tokOut.address} />{tokOut.symbol}</span>}
          </div>
          <div className="swap-panel-foot">
            <span className="cluster">
              {!tokenPickers && canNative(hops[n - 1].tokenOut) && nativeToggle(hops[n - 1].tokenOut.symbol, tr('Receive as'))}
              <UsdValue chainId={chainId} token={tokOut.address} amount={receiveValue} />
              {mode === 'exactIn' && quoting ? tr('Fetching quote…') : ''}
            </span>
          </div>
        </div>

        <RoutePath chainId={chainId} hops={hops} amounts={quoted} payNative={payNative} receiveNative={receiveNative} nativeToken={nativeToken} />

        <div className="stack" style={{ marginTop: 'var(--space-3)' }}>
          {quoteError && (
            <div className="stack" style={{ gap: 'var(--space-1)' }}>
              <span className="field-label">{tr('Pool {n}', { n: quoteError.hop + 1 })} · {hops[quoteError.hop].tokenIn.symbol} → {hops[quoteError.hop].tokenOut.symbol}</span>
              <QuoteError error={quoteError.cause instanceof Error ? quoteError.cause : new Error(String(quoteError.cause))} extraAbis={extraAbis} />
            </div>
          )}
          {quote.error && !quoteError && <div className="notice notice-danger" role="alert">{tr('Quote failed:')} {message(quote.error).split('\n')[0]}</div>}
          {quote.error && mode === 'exactIn' && (
            <div className="field">
              <label className="field-label" htmlFor="route-manual-limit">
                {tr('{what} ({symbol}), set by hand because the quote failed', { what: tr('Minimum received'), symbol: limitTok.symbol })}
              </label>
              <input id="route-manual-limit" className="input num" inputMode="decimal" value={manualLimitText} onChange={(e) => setManualLimitText(e.target.value)} placeholder={tr('0 accepts any output')} />
            </div>
          )}

          {limit !== undefined && (
            <div>
              <button className="details-toggle" aria-expanded={detailsOpen} aria-controls="route-details" onClick={() => setDetailsOpen(!detailsOpen)}>
                <span className="num muted">{rate !== undefined ? `1 ${tokIn.symbol} = ${fmtRate(rate)} ${tokOut.symbol}` : tr('Manual limit')}</span>
                <Icon.chevronDown />
              </button>
              {detailsOpen && (
                <div id="route-details" className="rows" style={{ padding: 'var(--space-2) var(--space-1) 0' }}>
                  <div className="row-kv">
                    <span>{mode === 'exactIn' ? tr('Minimum received') : tr('Maximum sent')}</span>
                    <span>{trimZeros(formatUnits(limit, limitTok.decimals))} {limitTok.symbol}</span>
                  </div>
                  <div className="row-kv"><span>{tr('Max slippage')}</span><span>{quoted ? `${slippagePct}%` : tr('manual')}</span></div>
                  {mode === 'exactOut' && n > 1 && (
                    <div className="subtle">{tr('Each intermediate token is bought with the slippage as a margin; what the next pool does not use is returned to you.')}</div>
                  )}
                  <div className="row-kv">
                    <span>{tr('Route')}</span>
                    <span>{tr('Universal Router (original)')} · {hops.map((h) => h.ref.version).join(' → ')}{payNative ? ` · ${tr('wraps native')}` : ''}{receiveNative ? ` · ${tr('unwraps to native')}` : ''}</span>
                  </div>
                  {quoted && hops.some((h) => hookOf(h)) && (
                    <div className="subtle">{tr('The hook saw the Quoter as msg.sender. The router call is simulated from your address before sending.')}</div>
                  )}
                </div>
              )}
            </div>
          )}

          <button className="btn btn-accent btn-block" disabled={!primary.enabled} onClick={primary.onClick}>{primary.label}</button>
          {outcome?.kind === 'simulation-failed' && !busy && blockers.length === 0 && (
            <button className="btn btn-outline" onClick={() => swap(true)} title={tr('Skips the simulation and sends with a fixed gas limit, so the revert is recorded on-chain')}>
              {tr('Send anyway (records the revert on-chain)')}
            </button>
          )}
        </div>
      </section>
      {outcome && <TxResult outcome={outcome} chainId={chainId} explorer={v4.chain.blockExplorers?.default.url} />}
    </>
  )
}


type PathStep =
  | { kind: 'token'; token: TokenInfo; amount?: bigint }
  | { kind: 'pool'; hop: RouteHop; index: number }
  | { kind: 'wrap' | 'unwrap' }

/**
 * The route drawn in order: each token with its quoted amount, each pool between the two tokens it swaps, and the
 * router's wrap/unwrap steps where native currency meets the wrapped token.
 */
function RoutePath({ chainId, hops, amounts, payNative, receiveNative, nativeToken }: {
  chainId: number
  hops: RouteHop[]
  amounts?: readonly bigint[]
  payNative: boolean
  receiveNative: boolean
  nativeToken: TokenInfo
}) {
  const tr = useT()
  const n = hops.length
  const steps: PathStep[] = []
  if (payNative) steps.push({ kind: 'token', token: nativeToken, amount: amounts?.[0] }, { kind: 'wrap' })
  hops.forEach((hop, i) => {
    if (i === 0) steps.push({ kind: 'token', token: hop.tokenIn, amount: amounts?.[0] })
    else if (hop.bridge) steps.push({ kind: hop.bridge }, { kind: 'token', token: hop.tokenIn, amount: amounts?.[i] })
    steps.push({ kind: 'pool', hop, index: i }, { kind: 'token', token: hop.tokenOut, amount: amounts?.[i + 1] })
  })
  if (receiveNative) steps.push({ kind: 'unwrap' }, { kind: 'token', token: nativeToken, amount: amounts?.[n] })

  return (
    <ol className="route-path" aria-label={tr('Route path')}>
      {steps.map((step, k) => (
        <li key={k} className={`route-step route-${step.kind}`}>
          {step.kind === 'token' ? (
            <>
              <TokenAvatar chainId={chainId} symbol={step.token.symbol} address={step.token.address} size={20} />
              <span className="route-token-text">
                <strong>{step.token.symbol}</strong>
                {step.amount !== undefined && (
                  <span className="route-amount">
                    <span className="num">{trimZeros(formatUnits(step.amount, step.token.decimals), 6)}</span>
                    <UsdValue chainId={chainId} token={step.token.address} amount={formatUnits(step.amount, step.token.decimals)} paren />
                  </span>
                )}
              </span>
            </>
          ) : step.kind === 'pool' ? (
            <span className="route-edge" title={step.hop.ref.id}>
              <Icon.arrowDown />
              <span className="tag">{tr('Pool {n}', { n: step.index + 1 })} · {step.hop.ref.version} · {poolFeeLabel(step.hop.ref)}</span>
            </span>
          ) : (
            <span className="route-edge">
              <Icon.arrowDown />
              <span className="tag tag-accent">{step.kind === 'wrap' ? tr('router wraps') : tr('router unwraps')}</span>
            </span>
          )}
        </li>
      ))}
    </ol>
  )
}
