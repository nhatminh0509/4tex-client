import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { keccak256, toHex, type Address } from 'viem'
import { V4_BY_ID } from '../v4/chains'
import { markIconFailed, tokenIconUrls, usableIconUrls } from '../lib/token-icons'
import { formatUsd, useTokenPrice } from '../lib/token-prices'
import { lowerAddress } from '../lib/address-case'
import { t, useT } from '../lib/i18n'

const svg = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const

export const Icon = {
  chevronDown: () => <svg {...svg}><path d="m6 9 6 6 6-6" /></svg>,
  chevronUp: () => <svg {...svg}><path d="m6 15 6-6 6 6" /></svg>,
  arrowDown: () => <svg {...svg}><path d="M12 5v14M19 12l-7 7-7-7" /></svg>,
  settings: () => <svg {...svg}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>,
  refresh: () => <svg {...svg}><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" /></svg>,
  swap: () => <svg {...svg}><path d="M4 8h14l-4-4M20 16H6l4 4" /></svg>,
  copy: () => <svg {...svg}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>,
  close: () => <svg {...svg}><path d="M18 6 6 18M6 6l12 12" /></svg>,
  external: () => <svg {...svg}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>,
  wallet: () => <svg {...svg}><path d="M20 7H5a2 2 0 0 1 0-4h13v4M3 5v14a2 2 0 0 0 2 2h15V7" /><circle cx="16" cy="14" r="1" /></svg>,
  check: () => <svg {...svg}><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></svg>,
  fail: () => <svg {...svg}><circle cx="12" cy="12" r="9" /><path d="m9 9 6 6M15 9l-6 6" /></svg>,
  clock: () => <svg {...svg}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  help: () => <svg {...svg}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01" /></svg>,
  tag: () => <svg {...svg}><path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z" transform="translate(0 0)" /><circle cx="8" cy="8" r="1.2" /></svg>,
  qr: () =><svg {...svg}><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><path d="M14 14h3v3M21 14v7h-4M14 18v3" /></svg>,
}

/**
 * Token logo from public icon repositories (Trust Wallet, then SmolDapp); falls back to initials on a
 * color derived from the address when no source has the token.
 */
export function TokenAvatar({ chainId, symbol, address, size = 24 }: { chainId: number; symbol: string; address: Address; size?: number }) {
  const urls = useMemo(
    () => usableIconUrls(tokenIconUrls(chainId, address, V4_BY_ID.get(chainId)?.chain.nativeCurrency.symbol ?? '')),
    [chainId, address],
  )
  const [index, setIndex] = useState(0)
  useEffect(() => setIndex(0), [urls])
  const url = urls[index]
  if (url) {
    return (
      <img
        className="token-avatar token-logo"
        src={url}
        alt=""
        width={size}
        height={size}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => { markIconFailed(url); setIndex(index + 1) }}
      />
    )
  }
  const hue = parseInt(keccak256(toHex(address.toLowerCase())).slice(2, 6), 16) % 360
  return (
    <span
      className="token-avatar"
      aria-hidden
      style={{ width: size, height: size, background: `oklch(58% 0.14 ${hue})`, fontSize: size >= 28 ? 11 : 10 }}
    >
      {symbol.slice(0, 3).toUpperCase()}
    </span>
  )
}

/**
 * The dollar value of an amount (a plain decimal string) of one token; shows nothing until a price is known.
 * `paren` writes it the way a block explorer does, `($1,234.56)` right after the amount.
 */
export function UsdValue({ chainId, token, amount, paren = false }: { chainId: number; token: Address; amount: string; paren?: boolean }) {
  const price = useTokenPrice(chainId, token)
  const n = Number(amount)
  if (!price || !amount.trim() || !Number.isFinite(n) || n <= 0) return null
  const usd = formatUsd(n * price.usd)
  return paren ? <span className="muted num">({usd})</span> : <span className="subtle num">≈ {usd}</span>
}

/** A plain decimal string with thousands separators in its whole part, as a block explorer writes amounts. */
export const groupDigits = (amount: string) => {
  const [whole, frac] = amount.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return frac === undefined ? grouped : `${grouped}.${frac}`
}

/** Open state that closes on Escape and on clicks outside the returned ref. */
export function useDismissable<T extends HTMLElement>() {
  const [open, setOpen] = useState(false)
  const ref = useRef<T>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return { open, setOpen, ref }
}

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const tr = useT()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={wide ? { width: 'min(640px, 100%)' } : undefined}>
        <div className="card-head" style={{ marginBottom: 0 }}>
          <h2 className="card-title">{title}</h2>
          <button className="btn btn-ghost btn-icon" aria-label={tr('Close')} onClick={onClose}><Icon.close /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** A labelled value on one row, with a button to copy it. */
export function ValueRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="row-kv">
      <span className="muted">{label}</span>
      <span className="cluster" style={{ justifyContent: 'flex-end', minWidth: 0 }}>
        <span className="mono break">{value}</span>
        <CopyButton value={value} label={t('Copy {label}', { label })} />
      </span>
    </div>
  )
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const tr = useT()
  const [copied, setCopied] = useState(false)
  return (
    <button
      className="btn btn-ghost btn-sm"
      aria-label={label}
      onClick={() => {
        navigator.clipboard?.writeText(lowerAddress(value)).then(() => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1200)
        }).catch(() => undefined)
      }}
    >
      {copied ? tr('Copied') : <Icon.copy />}
    </button>
  )
}

export const shortHex = (v: string, head = 6, tail = 4) => (v.length > head + tail + 1 ? `${v.slice(0, head)}…${v.slice(-tail)}` : v)
