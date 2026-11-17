import type { WalletMetadata } from '../bridge/walletkit'
import { APP_NAME } from '../tools'

// What the Wallet Connect bridge tells a dapp about itself: chosen by the user, kept in this browser only.
// It is a label, not a credential: no one verifies it, and a dapp shows whatever it is given.

const STORAGE_KEY = 'bridge-wallet-metadata'
const MAX_NAME = 64

export function defaultBridgeMetadata(): WalletMetadata {
  return {
    name: `${APP_NAME} Bridge`,
    description: `Forwards requests to the wallet connected in ${APP_NAME}; holds no key.`,
    url: typeof window === 'undefined' ? '' : window.location.origin,
    icons: [],
  }
}

const isHttpUrl = (value: string) => {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:'
  } catch {
    return false
  }
}

export type MetadataInput = { name: string; description: string; url: string; icon: string }

/** Checks what the user typed; answers the metadata to save, or what is wrong with it. */
export function parseBridgeMetadata(input: MetadataInput): { ok: true; metadata: WalletMetadata } | { ok: false; error: string } {
  const name = input.name.trim()
  const url = input.url.trim()
  const icon = input.icon.trim()
  if (!name) return { ok: false, error: 'Enter a wallet name.' }
  if (name.length > MAX_NAME) return { ok: false, error: `Keep the name under ${MAX_NAME} characters.` }
  if (!isHttpUrl(url)) return { ok: false, error: 'The URL must start with https:// or http://.' }
  if (icon && !isHttpUrl(icon)) return { ok: false, error: 'The icon must be an https:// or http:// image URL.' }
  return { ok: true, metadata: { name, description: input.description.trim(), url, icons: icon ? [icon] : [] } }
}

export function loadBridgeMetadata(): WalletMetadata {
  const fallback = defaultBridgeMetadata()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return fallback
    const saved = JSON.parse(raw) as Partial<WalletMetadata>
    const parsed = parseBridgeMetadata({
      name: typeof saved.name === 'string' ? saved.name : '',
      description: typeof saved.description === 'string' ? saved.description : '',
      url: typeof saved.url === 'string' ? saved.url : '',
      icon: Array.isArray(saved.icons) && typeof saved.icons[0] === 'string' ? saved.icons[0] : '',
    })
    return parsed.ok ? parsed.metadata : fallback
  } catch {
    return fallback
  }
}

export function saveBridgeMetadata(metadata: WalletMetadata): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(metadata))
  } catch {
    // Storage can be unavailable (private mode, blocked site data); the metadata then lasts only this page load.
  }
}

export function resetBridgeMetadata(): WalletMetadata {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing saved to remove.
  }
  return defaultBridgeMetadata()
}
