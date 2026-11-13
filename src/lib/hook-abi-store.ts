import type { Abi } from 'viem'

const key = (chainId: number, hook: string) => `v4-hook-abi:${chainId}:${hook.toLowerCase()}`

export function loadHookAbiText(chainId: number, hook: string): string {
  try {
    return localStorage.getItem(key(chainId, hook)) ?? ''
  } catch {
    return ''
  }
}

export function saveHookAbiText(chainId: number, hook: string, text: string) {
  try {
    if (text.trim()) localStorage.setItem(key(chainId, hook), text)
    else localStorage.removeItem(key(chainId, hook))
  } catch {
    // Storage unavailable: the ABI still applies for this session.
  }
}

/** Parses pasted ABI JSON (an array, or an object with an `abi` field as Foundry/Hardhat emit). */
export function parseHookAbi(text: string): { abi?: Abi; error?: string } {
  if (!text.trim()) return {}
  try {
    const parsed: unknown = JSON.parse(text)
    const abi = Array.isArray(parsed) ? parsed : (parsed as { abi?: unknown }).abi
    if (!Array.isArray(abi)) return { error: 'Expected a JSON ABI array or an object with an "abi" array' }
    return { abi: abi as Abi }
  } catch (e) {
    return { error: `Invalid JSON: ${(e as Error).message}` }
  }
}
