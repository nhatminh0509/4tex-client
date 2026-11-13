import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAccount, usePublicClient, useSwitchChain, useWalletClient } from 'wagmi'
import { formatUnits, isHex, parseUnits, zeroAddress, type Abi, type Hex } from 'viem'
import { getV4Chain } from '../v4/chains'
import { balanceOf, type TokenInfo } from '../v4/tokens'
import { applySlippage, type SwapMode } from '../v4/router'
import { deadlineIn, executeCall } from '../v4/execute'
import { decodeRevert, revertDataOf, type RevertFrame } from '../v4/errors'
import { revertDataOfTx, userDelta } from '../v4/result'
import { buildSwapPlan, canUseNative, poolSwapEvents, type SwapIntent } from '../pools/swap'
import { useQuote } from '../hooks/use-quote'
import { useApprovals } from '../hooks/use-approvals'
import { loadHookAbiText, parseHookAbi, saveHookAbiText } from '../lib/hook-abi-store'
import { saveSwapHistory } from '../lib/swap-history'
import { TxResult, type TxOutcome } from './tx-result'
import type { SelectedPool } from './pool-picker'
import { Icon, TokenAvatar, useDismissable } from './ui'

// Gas limit for "Send anyway", where estimation is impossible because the call reverts. High enough
// that a hook's own revert is reached instead of running out of gas.
const FORCE_SEND_GAS = 3_000_000n

/** Gas limit typed in settings; empty means the wallet estimates. */
function parseGas(text: string): bigint | undefined {
  const t = text.trim()
  if (!/^\d+$/.test(t)) return undefined
  const v = BigInt(t)
  return v > 0n ? v : undefined
}

function parseAmount(text: string, decimals: number): bigint | undefined {
  try {
    const v = parseUnits(text.trim(), decimals)
    return v > 0n ? v : undefined
  } catch {
    return undefined
  }
}

function parseLimit(text: string, decimals: number): bigint | undefined {
  try {
    const v = parseUnits(text.trim(), decimals)
    return v >= 0n ? v : undefined
  } catch {
    return undefined
  }
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function SwapForm({ chainId, pool, disabled, onSwapped, onConnect }: {
  chainId: number
  pool: SelectedPool
  disabled: boolean
  onSwapped: () => void
  onConnect: () => void
}) {
  const v4 = getV4Chain(chainId)
  const client = usePublicClient({ chainId })
  const { address, chainId: walletChainId } = useAccount()
  const { data: wallet } = useWalletClient({ chainId })
  const { switchChain, isPending: switching } = useSwitchChain()
  const settings = useDismissable<HTMLDivElement>()
  const [detailsOpen, setDetailsOpen] = useState(false)

  const [zeroForOne, setZeroForOne] = useState(true)
  const [mode, setMode] = useState<SwapMode>('exactIn')
  const [amountText, setAmountText] = useState('')
  const [manualLimitText, setManualLimitText] = useState('')
  const [slippagePct, setSlippagePct] = useState('0.5')
  const [deadlineMin, setDeadlineMin] = useState('20')
  const [gasText, setGasText] = useState('')
  const [hookData, setHookData] = useState('0x')
  const isV4 = pool.version === 'v4'
  const hooks = pool.version === 'v4' ? pool.key.hooks : zeroAddress
  // v2/v3 pools holding the wrapped native token: pay or receive native currency (router wraps/unwraps).
  const [useNative, setUseNative] = useState(true)
  const [hookAbiText, setHookAbiText] = useState(() => loadHookAbiText(chainId, hooks))
  const [busy, setBusy] = useState('')
  const [outcome, setOutcome] = useState<TxOutcome>()

  useEffect(() => {
    setHookAbiText(loadHookAbiText(chainId, hooks))
    setOutcome(undefined)
    if (!isV4) setHookData('0x')
  }, [chainId, pool.id, hooks, isV4])

  // Pool-side tokens, then what the user actually pays and receives (native instead of wrapped native).
  const [poolIn, poolOut] = zeroForOne ? [pool.token0, pool.token1] : [pool.token1, pool.token0]
  const nativeToken: TokenInfo = { address: zeroAddress, symbol: v4.chain.nativeCurrency.symbol, decimals: v4.chain.nativeCurrency.decimals }
  const nativeInPossible = canUseNative(v4, pool, poolIn.address)
  const nativeOutPossible = canUseNative(v4, pool, poolOut.address)
  const payNative = nativeInPossible && useNative
  const receiveNative = nativeOutPossible && useNative
  const tokIn = payNative ? nativeToken : poolIn
  const tokOut = receiveNative ? nativeToken : poolOut
  const currencyIn = tokIn.address
  const currencyOut = tokOut.address
  const exactTok = mode === 'exactIn' ? tokIn : tokOut
  const limitTok = mode === 'exactIn' ? tokOut : tokIn

  const amount = parseAmount(amountText, exactTok.decimals)
  const hookDataValid = isHex(hookData) && hookData.length % 2 === 0
  const slippageBps = Math.round(Number(slippagePct) * 100)
  const slippageValid = Number.isFinite(slippageBps) && slippageBps >= 0 && slippageBps < 10_000
  const deadlineValid = Number(deadlineMin) > 0
  const gasLimit = parseGas(gasText)
  const gasValid = gasText.trim() === '' || gasLimit !== undefined
  const hookAbi = useMemo(() => parseHookAbi(hookAbiText), [hookAbiText])
  const extraAbis: Abi[] = hookAbi.abi ? [hookAbi.abi] : []

  const quote = useQuote(chainId, pool, { zeroForOne, mode, amount, hookData: isV4 && hookDataValid ? (hookData as Hex) : '0x' })
  // When the Quoter reverts (for example a hook that rejects the Quoter as caller), the user can set the
  // limit by hand; the router call is still simulated before sending.
  const manualLimit = quote.error && manualLimitText.trim() ? parseLimit(manualLimitText, limitTok.decimals) : undefined
  const manualLimitValid = manualLimit !== undefined && (mode === 'exactIn' || manualLimit > 0n)
  const limit = quote.data && slippageValid
    ? applySlippage(quote.data.amount, mode, slippageBps)
    : manualLimitValid ? manualLimit : undefined
  const maxIn = mode === 'exactIn' ? amount : limit

  const balance = useQuery({
    queryKey: ['balance', chainId, currencyIn, address, outcome?.kind === 'mined' ? outcome.hash : ''],
    enabled: !!client && !!address,
    queryFn: () => balanceOf(client!, currencyIn, address!),
  })
  const approvals = useApprovals(chainId, currencyIn, address, maxIn, tokIn.symbol)

  const wrongChain = !!address && walletChainId !== chainId
  // Everything except the router simulation; "Send anyway" bypasses only that.
  const blockers = [
    !address && 'Connect a wallet',
    wrongChain && `Switch your wallet to chain ${chainId}`,
    disabled && (pool.version === 'v2' ? 'This pair has no reserves' : 'Pool is not initialized'),
    !amount && 'Enter an amount',
    isV4 && !hookDataValid && 'hookData must be even-length hex starting with 0x',
    !slippageValid && 'Slippage must be between 0 and 100%',
    !deadlineValid && 'Deadline must be positive',
    !gasValid && 'Gas limit must be a positive whole number',
    amount && !quote.data && !quote.error && 'Waiting for quote',
    quote.error && limit === undefined && `Quote failed: enter ${mode === 'exactIn' ? 'a minimum received' : 'a maximum sent'} by hand`,
    approvals.isLoading && 'Checking approvals',
    approvals.error && `Could not read approvals: ${message(approvals.error).split('\n')[0]}`,
    approvals.data?.length && 'Approvals pending',
    balance.data !== undefined && maxIn !== undefined && balance.data < maxIn && `Insufficient ${tokIn.symbol} balance`,
  ].filter(Boolean) as string[]

  const intent = (): SwapIntent => ({
    zeroForOne, mode, amount: amount!, limit: limit!, hookData: isV4 ? (hookData as Hex) : '0x', recipient: address!,
    payNative, receiveNative,
  })

  async function approve(step: NonNullable<typeof approvals.data>[number]) {
    if (!wallet || !client || !address) return
    setBusy(step.label)
    try {
      const hash = await wallet.writeContract({ ...step.request, account: address, chain: v4.chain } as Parameters<typeof wallet.writeContract>[0])
      const receipt = await client.waitForTransactionReceipt({ hash })
      if (receipt.status !== 'success') setOutcome({ kind: 'send-failed', message: `${step.label} reverted (tx ${hash})` })
    } catch (e) {
      setOutcome({ kind: 'send-failed', message: message(e) })
    } finally {
      await approvals.refetch()
      setBusy('')
    }
  }

  async function swap(force: boolean) {
    if (!wallet || !client || !address || blockers.length) return
    setOutcome(undefined)
    const swapped = { zeroForOne, mode, requested: amount!, tokenIn: tokIn, tokenOut: tokOut }
    let call
    try {
      call = executeCall(v4, buildSwapPlan(pool, intent()), deadlineIn(Number(deadlineMin)))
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
      // Each follow-up read can fail on its own (for example an RPC without the previous block); the
      // mined transaction is still shown.
      const [deltaIn, deltaOut, frames] = await Promise.all([
        userDelta(client, receipt, currencyIn, address).catch(() => undefined),
        userDelta(client, receipt, currencyOut, address).catch(() => undefined),
        receipt.status === 'reverted'
          ? revertDataOfTx(client, hash).then((d) => (d ? decodeRevert(d, extraAbis) : [])).catch((): RevertFrame[] => [])
          : Promise.resolve([] as RevertFrame[]),
      ])
      setOutcome({
        kind: 'mined', hash, receipt, ...swapped,
        swaps: poolSwapEvents(pool, v4, receipt),
        deltaIn, deltaOut, frames,
      })
      const requestedToken = mode === 'exactIn' ? tokIn : tokOut
      saveSwapHistory(chainId, {
        hash, chainId, at: Date.now(), status: receipt.status === 'success' ? 'success' : 'reverted',
        pool: `${pool.token0.symbol}/${pool.token1.symbol} ${pool.version}`,
        summary: `${tokIn.symbol} → ${tokOut.symbol}, ${mode === 'exactIn' ? 'exact in' : 'exact out'} ${trimZeros(formatUnits(swapped.requested, requestedToken.decimals))} ${requestedToken.symbol}`,
      })
      onSwapped()
      await Promise.all([approvals.refetch(), quote.refetch(), balance.refetch()])
    } catch (e) {
      setOutcome({ kind: 'send-failed', message: `Transaction ${hash} sent, but reading its receipt failed: ${message(e)}` })
    } finally {
      setBusy('')
    }
  }

  // Typing in "You pay" makes it exact input; typing in "You receive" makes it exact output.
  const edit = (side: SwapMode) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value.replace(',', '.')
    if (text !== '' && !/^\d*\.?\d*$/.test(text)) return
    setMode(side)
    setAmountText(text)
  }
  // Flipping keeps the typed amount on the same token, so it moves to the other panel.
  const flip = () => {
    setZeroForOne(!zeroForOne)
    setMode(mode === 'exactIn' ? 'exactOut' : 'exactIn')
  }
  const quotedText = quote.data ? trimZeros(formatUnits(quote.data.amount, limitTok.decimals)) : ''
  const payValue = mode === 'exactIn' ? amountText : quotedText
  const receiveValue = mode === 'exactOut' ? amountText : quotedText
  const quoting = !!amount && quote.isFetching && !quote.data

  const rate = quote.data && amount
    ? (() => {
      const inAmt = Number(formatUnits(mode === 'exactIn' ? amount : quote.data.amount, tokIn.decimals))
      const outAmt = Number(formatUnits(mode === 'exactIn' ? quote.data.amount : amount, tokOut.decimals))
      return inAmt > 0 ? outAmt / inAmt : undefined
    })()
    : undefined

  // One primary action, chosen in the order the user has to act.
  const pendingStep = approvals.data?.[0]
  const primary: { label: ReactNode; onClick?: () => void; enabled: boolean } =
    busy ? { label: <><span className="spinner" aria-hidden /> {busy}</>, enabled: false }
      : !address ? { label: 'Connect wallet', onClick: onConnect, enabled: true }
        : wrongChain ? { label: switching ? 'Switching network' : `Switch to ${v4.chain.name}`, onClick: () => switchChain({ chainId }), enabled: !switching }
          : pendingStep && blockers.every((b) => b === 'Approvals pending')
            ? { label: approvals.data!.length > 1 ? `${pendingStep.label} (1 of ${approvals.data!.length})` : pendingStep.label, onClick: () => approve(pendingStep), enabled: true }
            : blockers.length ? { label: blockers[0], enabled: false }
              : { label: 'Swap', onClick: () => swap(false), enabled: true }

  const customHookData = isV4 && hookDataValid && hookData !== '0x'
  const nativeToggle = (side: 'pay' | 'receive') => {
    const possible = side === 'pay' ? nativeInPossible : nativeOutPossible
    if (!possible) return null
    const wrapped = side === 'pay' ? poolIn.symbol : poolOut.symbol
    return (
      <div className="segmented" role="group" aria-label={`${side === 'pay' ? 'Pay' : 'Receive'} as`}>
        <button aria-pressed={useNative} onClick={() => setUseNative(true)}>{nativeToken.symbol}</button>
        <button aria-pressed={!useNative} onClick={() => setUseNative(false)}>{wrapped}</button>
      </div>
    )
  }

  return (
    <>
      <section className="card card-raised" aria-label="Swap">
        <div className="card-head">
          <div className="cluster">
            <h2 className="card-title">Swap</h2>
            {customHookData && <span className="tag tag-accent" title={hookData}>hookData set</span>}
            {isV4 && !hookDataValid && <span className="tag tag-danger">Invalid hookData</span>}
          </div>
          <div className="popover-anchor" ref={settings.ref}>
            <button className="btn btn-ghost btn-sm" aria-expanded={settings.open} aria-haspopup="dialog" onClick={() => settings.setOpen(!settings.open)}>
              <span className="num">{slippageValid ? `${slippagePct}% slippage` : 'Slippage?'}</span> <Icon.settings />
            </button>
            {settings.open && (
              <div className="popover" role="dialog" aria-label="Swap settings">
                <div className="field">
                  <span className="field-label">Max slippage</span>
                  <div className="cluster">
                    <div className="segmented" role="group" aria-label="Slippage presets">
                      {['0.1', '0.5', '1'].map((v) => <button key={v} aria-pressed={slippagePct === v} onClick={() => setSlippagePct(v)}>{v}%</button>)}
                    </div>
                    <input className="input num" style={{ flex: 1, minWidth: 64 }} aria-label="Custom slippage percent" inputMode="decimal" value={slippagePct} onChange={(e) => setSlippagePct(e.target.value)} />
                  </div>
                  {!slippageValid && <span className="field-error">Use a value from 0 to 99.99.</span>}
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="deadline">Deadline (minutes)</label>
                  <input id="deadline" className="input num" inputMode="numeric" value={deadlineMin} onChange={(e) => setDeadlineMin(e.target.value)} />
                  {!deadlineValid && <span className="field-error">Must be more than 0.</span>}
                </div>
                <div className="field">
                  <label className="field-label" htmlFor="gas">Gas limit (optional)</label>
                  <input id="gas" className="input num" inputMode="numeric" value={gasText} placeholder="Auto" onChange={(e) => setGasText(e.target.value)} />
                  <span className="subtle">Empty lets the wallet estimate. Set it when a hook uses more gas than the estimate allows.</span>
                  {!gasValid && <span className="field-error">Use a positive whole number.</span>}
                </div>
                {isV4 && <div className="field">
                  <label className="field-label" htmlFor="hookdata">hookData (hex)</label>
                  <input id="hookdata" className="input mono" spellCheck={false} value={hookData} onChange={(e) => setHookData(e.target.value.trim())} />
                  {!hookDataValid && <span className="field-error">Even-length hex starting with 0x.</span>}
                </div>}
                {isV4 && <div className="field">
                  <label className="field-label" htmlFor="hookabi">
                    Hook ABI for error names {hookAbi.abi ? `(${hookAbi.abi.filter((i) => i.type === 'error').length} errors)` : ''}
                  </label>
                  <textarea
                    id="hookabi" className="input mono" rows={3} spellCheck={false}
                    value={hookAbiText}
                    placeholder='[{"type":"error","name":"Blocked","inputs":[]}]'
                    onChange={(e) => { setHookAbiText(e.target.value); saveHookAbiText(chainId, hooks, e.target.value) }}
                  />
                  {hookAbi.error && <span className="field-error">{hookAbi.error}</span>}
                </div>}
              </div>
            )}
          </div>
        </div>

        <div className="swap-panel">
          <label className="swap-panel-label" htmlFor="pay">You pay{mode === 'exactOut' && amountText ? ' (estimated)' : ''}</label>
          <div className="swap-panel-row">
            <input
              id="pay" className={`amount-input${mode === 'exactOut' ? ' is-quoted' : ''}`}
              inputMode="decimal" autoComplete="off" placeholder="0"
              value={payValue} onChange={edit('exactIn')}
            />
            <span className="token-pill"><TokenAvatar chainId={chainId} symbol={tokIn.symbol} address={tokIn.address} />{tokIn.symbol}</span>
          </div>
          <div className="swap-panel-foot">
            <span className="cluster">{nativeToggle('pay')}{mode === 'exactOut' && quoting ? 'Fetching quote…' : ''}</span>
            {balance.data !== undefined && (
              <span className="cluster num">
                Balance {trimZeros(formatUnits(balance.data, tokIn.decimals), 6)}
                {balance.data > 0n && tokIn.address !== '0x0000000000000000000000000000000000000000' && (
                  <button className="link-btn" onClick={() => { setMode('exactIn'); setAmountText(formatUnits(balance.data!, tokIn.decimals)) }}>Max</button>
                )}
              </span>
            )}
          </div>
        </div>

        <div className="flip-wrap">
          <button className="flip-btn" aria-label={`Swap direction: ${tokOut.symbol} to ${tokIn.symbol}`} onClick={flip}><Icon.arrowDown /></button>
        </div>

        <div className="swap-panel">
          <label className="swap-panel-label" htmlFor="receive">You receive{mode === 'exactIn' && amountText ? ' (estimated)' : ''}</label>
          <div className="swap-panel-row">
            <input
              id="receive" className={`amount-input${mode === 'exactIn' ? ' is-quoted' : ''}`}
              inputMode="decimal" autoComplete="off" placeholder="0"
              value={receiveValue} onChange={edit('exactOut')}
            />
            <span className="token-pill"><TokenAvatar chainId={chainId} symbol={tokOut.symbol} address={tokOut.address} />{tokOut.symbol}</span>
          </div>
          <div className="swap-panel-foot">
            <span className="cluster">{nativeToggle('receive')}{mode === 'exactIn' && quoting ? 'Fetching quote…' : ''}</span>
            <span className="subtle">{zeroForOne ? 'zeroForOne' : 'oneForZero'}</span>
          </div>
        </div>

        <div className="stack" style={{ marginTop: 'var(--space-3)' }}>
          {quote.error && <QuoteError error={quote.error} extraAbis={extraAbis} />}
          {quote.error && (
            <div className="field">
              <label className="field-label" htmlFor="manual-limit">
                {mode === 'exactIn' ? 'Minimum received' : 'Maximum sent'} ({limitTok.symbol}), set by hand because the quote failed
              </label>
              <input id="manual-limit" className="input num" inputMode="decimal" value={manualLimitText} onChange={(e) => setManualLimitText(e.target.value)} placeholder={mode === 'exactIn' ? '0 accepts any output' : '0.11'} />
            </div>
          )}

          {limit !== undefined && (
            <div>
              <button className="details-toggle" aria-expanded={detailsOpen} aria-controls="swap-details" onClick={() => setDetailsOpen(!detailsOpen)}>
                <span className="num muted">{rate !== undefined ? `1 ${tokIn.symbol} = ${fmtRate(rate)} ${tokOut.symbol}` : 'Manual limit'}</span>
                <Icon.chevronDown />
              </button>
              {detailsOpen && (
                <div id="swap-details" className="rows" style={{ padding: 'var(--space-2) var(--space-1) 0' }}>
                  <div className="row-kv">
                    <span>{mode === 'exactIn' ? 'Minimum received' : 'Maximum sent'}</span>
                    <span>{trimZeros(formatUnits(limit, limitTok.decimals))} {limitTok.symbol}</span>
                  </div>
                  <div className="row-kv"><span>Max slippage</span><span>{quote.data ? `${slippagePct}%` : 'manual'}</span></div>
                  {quote.data?.gasEstimate !== undefined && <div className="row-kv"><span>Quoter gas estimate</span><span>{quote.data.gasEstimate.toLocaleString('en-US')}</span></div>}
                  <div className="row-kv"><span>Route</span><span>Universal Router (original) · {pool.version}{payNative ? ' · wraps native' : ''}{receiveNative ? ' · unwraps to native' : ''}</span></div>
                  {quote.data && hooks !== zeroAddress && (
                    <div className="subtle">The hook saw the Quoter as msg.sender. The router call is simulated from your address before sending.</div>
                  )}
                </div>
              )}
            </div>
          )}

          <button className="btn btn-accent btn-block" disabled={!primary.enabled} onClick={primary.onClick}>{primary.label}</button>
          {outcome?.kind === 'simulation-failed' && !busy && blockers.length === 0 && (
            <button className="btn btn-outline" onClick={() => swap(true)} title="Skips the simulation and sends with a fixed gas limit, so the revert is recorded on-chain">
              Send anyway (records the revert on-chain)
            </button>
          )}
        </div>
      </section>
      {outcome && <TxResult outcome={outcome} pool={pool} explorer={v4.chain.blockExplorers?.default.url} />}
    </>
  )
}

function trimZeros(text: string, maxDecimals = 10): string {
  const [int, dec = ''] = text.split('.')
  const d = dec.slice(0, maxDecimals).replace(/0+$/, '')
  return d ? `${int}.${d}` : int
}

function fmtRate(n: number): string {
  if (n === 0) return '0'
  if (n >= 1e-4 && n < 1e12) return n.toLocaleString('en-US', { maximumSignificantDigits: 6 })
  return n.toExponential(4)
}

function QuoteError({ error, extraAbis }: { error: Error; extraAbis: Abi[] }) {
  const data = revertDataOf(error)
  const frames = data ? decodeRevert(data, extraAbis) : []
  const last = frames[frames.length - 1]
  return (
    <div className="notice notice-danger" role="alert">
      Quote failed: {last ? `${last.name}${last.target ? ` in ${last.target}` : ''}` : error.message.split('\n')[0]}
    </div>
  )
}
