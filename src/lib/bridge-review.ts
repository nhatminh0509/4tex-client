import { useSyncExternalStore } from 'react'

// Whether a dapp's request waits for the user's decision in the bridge before it reaches the wallet. On by
// default. Off, requests go straight to the wallet, which still asks the user to approve each one.

const STORAGE_KEY = 'bridge-review-requests'
const listeners = new Set<() => void>()
// The setting for this page load when storage cannot be written.
let unsaved: boolean | undefined

function load(): boolean {
  if (unsaved !== undefined) return unsaved
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

/** The current setting. The bridge reads it for each request, so a change applies to the next request. */
export const reviewRequestsNow = load

export function saveReviewRequests(review: boolean): void {
  try {
    if (review) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, 'off')
    unsaved = undefined
  } catch {
    // Storage can be unavailable (private mode, blocked site data); the setting then lasts only this page load.
    unsaved = review
  }
  listeners.forEach((l) => l())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useReviewRequests(): boolean {
  return useSyncExternalStore(subscribe, load)
}
