import { useSyncExternalStore } from 'react'

// The colour theme the viewer picked: follow the system, or force light or dark. Kept in this browser
// (`theme` in localStorage). The choice is written to <html data-theme>, which styles.css reads.

export type ThemePreference = 'system' | 'light' | 'dark'

const STORAGE_KEY = 'theme'
const PREFERENCES: readonly ThemePreference[] = ['system', 'light', 'dark']

const readPreference = (): ThemePreference => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return PREFERENCES.includes(raw as ThemePreference) ? (raw as ThemePreference) : 'system'
  } catch {
    return 'system'
  }
}

const apply = (preference: ThemePreference) => {
  if (preference === 'system') document.documentElement.removeAttribute('data-theme')
  else document.documentElement.setAttribute('data-theme', preference)
}

let preference = readPreference()
const listeners = new Set<() => void>()

/** Applies the saved theme before the first render, so a page loads in the viewer's theme without a flash. */
export function applySavedTheme() {
  apply(preference)
}

export const getThemePreference = () => preference

export function setThemePreference(next: ThemePreference) {
  preference = next
  apply(next)
  try {
    if (next === 'system') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // Storage unavailable: the theme holds until the page is closed.
  }
  listeners.forEach((l) => l())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, getThemePreference, getThemePreference)
}
