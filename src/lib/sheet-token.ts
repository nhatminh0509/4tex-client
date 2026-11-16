import { useSyncExternalStore } from 'react'

// Writing to the shared (global) data needs the token the sheet checks. The user types it for each change: it is
// asked for with a dialog, held only while that change is sent, and never stored in this browser or in the page.

let pending: ((token: string | undefined) => void) | undefined
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

/** Opens the token dialog and resolves with the token the user typed, or undefined when they cancel. */
export function requestSheetToken(): Promise<string | undefined> {
  return new Promise((resolve) => {
    pending?.(undefined)
    pending = resolve
    notify()
  })
}

/** Answers the open request (called by the dialog). */
export function answerSheetToken(token: string | undefined) {
  const resolve = pending
  pending = undefined
  notify()
  resolve?.(token)
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** Whether the token dialog is open. */
export const useSheetTokenOpen = () => useSyncExternalStore(subscribe, () => pending !== undefined)

/** Where a saved item is kept: in this browser (`local`) or in the shared sheet (`global`). */
export type SheetScope = 'local' | 'global'
