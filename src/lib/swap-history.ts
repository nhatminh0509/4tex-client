import type { Hex } from 'viem'

/** A swap this browser sent and saw mined. Kept per chain so each chain's history stays separate. */
export type SwapHistoryEntry = {
  hash: Hex
  chainId: number
  at: number
  status: 'success' | 'reverted'
  /** Pool pair and version, e.g. "WETH/USDC v3". */
  pool: string
  /** Human-readable amounts, e.g. "WETH → USDC, exact in 0.1 WETH". */
  summary: string
}

const MAX = 50
const storageKey = (chainId: number) => `v4-swap-history:${chainId}`

export function loadSwapHistory(chainId: number): SwapHistoryEntry[] {
  try {
    const raw = localStorage.getItem(storageKey(chainId))
    const parsed: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? (parsed as SwapHistoryEntry[]).filter((e) => e && typeof e.hash === 'string') : []
  } catch {
    return []
  }
}

export function clearSwapHistory(chainId: number): void {
  try {
    localStorage.removeItem(storageKey(chainId))
  } catch {
    // Storage can be unavailable; nothing was saved there to clear.
  }
}

export function saveSwapHistory(chainId: number, entry: SwapHistoryEntry): SwapHistoryEntry[] {
  const next = [entry, ...loadSwapHistory(chainId).filter((e) => e.hash !== entry.hash)].slice(0, MAX)
  try {
    localStorage.setItem(storageKey(chainId), JSON.stringify(next))
  } catch {
    // Storage can be unavailable (private mode, blocked site data); the entry then lasts for this page only.
  }
  return next
}
