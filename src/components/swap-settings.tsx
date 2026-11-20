import { useState, type ReactNode } from 'react'
import { parseUnits } from 'viem'
import { useT } from '../lib/i18n'
import { Icon, useDismissable } from './ui'

// The parts the swap cards share: the settings popover (slippage, deadline, gas) and the parsing of typed amounts.

/** Gas limit for "Send anyway", where estimation is impossible because the call reverts. High enough
 * that a hook's own revert is reached instead of running out of gas. */
export const FORCE_SEND_GAS = 3_000_000n

/** Gas limit typed in settings; empty means the wallet estimates. */
function parseGas(text: string): bigint | undefined {
  const t = text.trim()
  if (!/^\d+$/.test(t)) return undefined
  const v = BigInt(t)
  return v > 0n ? v : undefined
}

/** A positive amount typed in token units. */
export function parseAmount(text: string, decimals: number): bigint | undefined {
  try {
    const v = parseUnits(text.trim(), decimals)
    return v > 0n ? v : undefined
  } catch {
    return undefined
  }
}

/** A limit typed in token units; zero is allowed. */
export function parseLimit(text: string, decimals: number): bigint | undefined {
  try {
    const v = parseUnits(text.trim(), decimals)
    return v >= 0n ? v : undefined
  } catch {
    return undefined
  }
}

export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function trimZeros(text: string, maxDecimals = 10): string {
  const [int, dec = ''] = text.split('.')
  const d = dec.slice(0, maxDecimals).replace(/0+$/, '')
  return d ? `${int}.${d}` : int
}

export function fmtRate(n: number): string {
  if (n === 0) return '0'
  if (n >= 1e-4 && n < 1e12) return n.toLocaleString('en-US', { maximumSignificantDigits: 6 })
  return n.toExponential(4)
}

/** Slippage, deadline and gas limit as typed, with their parsed values and validity. */
export function useSwapSettings() {
  const [slippagePct, setSlippagePct] = useState('0.5')
  const [deadlineMin, setDeadlineMin] = useState('20')
  const [gasText, setGasText] = useState('')
  const slippageBps = Math.round(Number(slippagePct) * 100)
  const gasLimit = parseGas(gasText)
  return {
    slippagePct, setSlippagePct, deadlineMin, setDeadlineMin, gasText, setGasText,
    slippageBps,
    slippageValid: Number.isFinite(slippageBps) && slippageBps >= 0 && slippageBps < 10_000,
    deadlineValid: Number(deadlineMin) > 0,
    gasLimit,
    gasValid: gasText.trim() === '' || gasLimit !== undefined,
  }
}

export type SwapSettings = ReturnType<typeof useSwapSettings>

/** The settings button and its popover; `children` adds card-specific fields below the shared ones. */
export function SwapSettingsButton({ s, children }: { s: SwapSettings; children?: ReactNode }) {
  const tr = useT()
  const popover = useDismissable<HTMLDivElement>()
  return (
    <div className="popover-anchor" ref={popover.ref}>
      <button className="btn btn-ghost btn-sm" aria-expanded={popover.open} aria-haspopup="dialog" onClick={() => popover.setOpen(!popover.open)}>
        <span className="num">{s.slippageValid ? tr('{value}% slippage', { value: s.slippagePct }) : tr('Slippage?')}</span> <Icon.settings />
      </button>
      {popover.open && (
        <div className="popover" role="dialog" aria-label={tr('Swap settings')}>
          <div className="field">
            <span className="field-label">{tr('Max slippage')}</span>
            <div className="cluster">
              <div className="segmented" role="group" aria-label={tr('Slippage presets')}>
                {['0.1', '0.5', '1'].map((v) => <button key={v} aria-pressed={s.slippagePct === v} onClick={() => s.setSlippagePct(v)}>{v}%</button>)}
              </div>
              <input className="input num" style={{ flex: 1, minWidth: 64 }} aria-label={tr('Custom slippage percent')} inputMode="decimal" value={s.slippagePct} onChange={(e) => s.setSlippagePct(e.target.value)} />
            </div>
            {!s.slippageValid && <span className="field-error">{tr('Use a value from 0 to 99.99.')}</span>}
          </div>
          <div className="field">
            <label className="field-label" htmlFor="deadline">{tr('Deadline (minutes)')}</label>
            <input id="deadline" className="input num" inputMode="numeric" value={s.deadlineMin} onChange={(e) => s.setDeadlineMin(e.target.value)} />
            {!s.deadlineValid && <span className="field-error">{tr('Must be more than 0.')}</span>}
          </div>
          <div className="field">
            <label className="field-label" htmlFor="gas">{tr('Gas limit (optional)')}</label>
            <input id="gas" className="input num" inputMode="numeric" value={s.gasText} placeholder={tr('Auto')} onChange={(e) => s.setGasText(e.target.value)} />
            <span className="subtle">{tr('Empty lets the wallet estimate. Set it when a hook uses more gas than the estimate allows.')}</span>
            {!s.gasValid && <span className="field-error">{tr('Use a positive whole number.')}</span>}
          </div>
          {children}
        </div>
      )}
    </div>
  )
}
