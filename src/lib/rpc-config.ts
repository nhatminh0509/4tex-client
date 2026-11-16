import { useSyncExternalStore } from 'react'
import { V4_BY_ID } from '../v4/chains'

// The RPC endpoints the app uses, per network, kept in this browser (`rpc-urls:<chainId>`: a JSON array of
// URLs). They are tried in order, then the one from `VITE_RPC_<chainId>`, then the network's public RPCs, so
// the app keeps working when yours is down. They apply to every request the app makes; a transaction you
// send is submitted by your wallet through its own RPC.
const PREFIX = 'rpc-urls:'

let version = 0
const listeners = new Set<() => void>()
const notify = () => {
  version++
  listeners.forEach((l) => l())
}
export const getRpcVersion = () => version
export function subscribeRpcConfig(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
/** Re-renders the caller whenever an RPC list changes (here or in another tab). */
export const useRpcVersion = () => useSyncExternalStore(subscribeRpcConfig, getRpcVersion)
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === null || e.key.startsWith(PREFIX)) notify() })
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Checks an RPC URL typed by the user. It must be https (a page served over https cannot call plain http),
 * except for a local node such as an anvil fork, and must not carry credentials (the browser refuses
 * those): put an API key in the path or query instead.
 */
export function parseRpcUrl(input: string): { url?: string; error?: string } {
  const text = input.trim()
  if (!text) return { error: 'Enter a URL.' }
  let u: URL
  try {
    u = new URL(text)
  } catch {
    return { error: 'Not a valid URL (it should look like https://rpc.example.com).' }
  }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOCAL_HOSTS.has(u.hostname))) {
    return { error: u.protocol === 'http:' ? 'Use https. Plain http works only for a local node (localhost).' : 'Use an http(s) URL.' }
  }
  if (u.username || u.password) return { error: 'Remove the user name and password from the URL; the browser refuses them. Put an API key in the path or query instead.' }
  return { url: text }
}

/** The key two spellings of the same endpoint share: host in lowercase, a trailing slash ignored. */
export const endpointKey = (url: string) => {
  const u = new URL(url)
  return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}${u.search}`
}

/** Keeps the valid URLs, without duplicates, in their order. */
export function normalizeRpcList(urls: readonly unknown[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const value of urls) {
    const { url } = typeof value === 'string' ? parseRpcUrl(value) : {}
    if (!url) continue
    const key = endpointKey(url)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(url)
  }
  return out
}

/** The URLs the user set for a network, in order. */
export function getRpcUrls(chainId: number): string[] {
  try {
    const raw = localStorage.getItem(`${PREFIX}${chainId}`)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? normalizeRpcList(parsed) : []
  } catch {
    return []
  }
}

/** Saves the user's list for a network (an empty list removes it, which goes back to the defaults). */
export function setRpcUrls(chainId: number, urls: readonly string[]) {
  const list = normalizeRpcList(urls)
  try {
    if (list.length) localStorage.setItem(`${PREFIX}${chainId}`, JSON.stringify(list))
    else localStorage.removeItem(`${PREFIX}${chainId}`)
  } catch {
    // Storage full or unavailable: the list does not persist.
  }
  notify()
}

/** The RPC from `VITE_RPC_<chainId>` (compiled into the page), if set. */
export function envRpcUrl(chainId: number): string | undefined {
  const value = (import.meta.env as Record<string, string | undefined>)[`VITE_RPC_${chainId}`]?.trim()
  return value ? parseRpcUrl(value).url : undefined
}

/** The network's own public RPCs. */
export const defaultRpcUrls = (chainId: number): string[] => [...(V4_BY_ID.get(chainId)?.chain.rpcUrls.default.http ?? [])]

/** Every URL tried for a network, in order: yours, then `VITE_RPC_<chainId>`, then the public ones. */
export function effectiveRpcUrls(chainId: number): string[] {
  const env = envRpcUrl(chainId)
  return normalizeRpcList([...getRpcUrls(chainId), ...(env ? [env] : []), ...defaultRpcUrls(chainId)])
}

/** The URL without its path and query, which is where API keys live. */
export function maskRpcUrl(url: string): string {
  try {
    const u = new URL(url)
    return `${u.origin}${u.pathname !== '/' || u.search ? '/…' : ''}`
  } catch {
    return url
  }
}
