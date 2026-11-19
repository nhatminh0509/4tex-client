import { useSyncExternalStore } from 'react'
import { VI } from './i18n-vi'

// The interface language: English or Vietnamese. The English text is the key: a string that has no Vietnamese
// entry shows in English, so a new string never breaks the page. `{name}` in a string is filled from the values
// passed to `t`. The choice is kept in this browser (`lang` in localStorage) and written to <html lang>.

export type Lang = 'en' | 'vi'

const STORAGE_KEY = 'lang'
const LANGS: readonly Lang[] = ['en', 'vi']

const readLang = (): Lang => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return LANGS.includes(raw as Lang) ? (raw as Lang) : 'en'
  } catch {
    return 'en'
  }
}

let lang: Lang = readLang()
const listeners = new Set<() => void>()

/** Sets <html lang> to the saved language, before the first render. */
export function applySavedLang() {
  document.documentElement.lang = lang
}

export const getLang = () => lang

export function setLang(next: Lang) {
  lang = next
  document.documentElement.lang = next
  try {
    if (next === 'en') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, next)
  } catch {
    // Storage unavailable: the language holds until the page is closed.
  }
  listeners.forEach((l) => l())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** The current language. A component that calls it re-renders when the language changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, getLang)
}

/** Translates an English text into the current language, outside React (module constants, document titles). */
export function t(text: string, values?: Record<string, string | number | undefined>): string {
  let out = lang === 'vi' ? (VI[text] ?? text) : text
  if (values) for (const [name, value] of Object.entries(values)) out = out.replaceAll(`{${name}}`, value === undefined ? '' : String(value))
  return out
}

/** A counted text: `one` for 1, `many` otherwise, both with `{count}`. */
export function plural(n: number, one: string, many: string): string {
  return t(n === 1 ? one : many, { count: n })
}

/** The translator for a component: it re-renders the component when the language changes. */
export function useT(): typeof t {
  useLang()
  return t
}
